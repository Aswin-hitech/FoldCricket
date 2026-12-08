"""
Creator dashboard API.

Insights are read-only and gated behind a signed-in creator session.
Credentials live only on the server (CREATOR_USERNAME / CREATOR_PASSWORD_HASH);
a successful login returns a signed, expiring bearer token that the
dashboard sends as ``Authorization: Bearer``. The optional
``X-Creator-Key`` header stays available for automation.
"""

import hmac

from flask import Blueprint, current_app, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from ..repositories import sqlite as sqlite_repo
from ..repositories.insights import get_creator_insights
from ..security.utils import SimpleRateLimiter
from ..services.creator_ai_review import (
    get_ai_review_bundle,
    merge_feedback,
    merge_supabase_matches_into_insights,
    supabase_matches_to_history_rows,
)
from ..services.platform_analytics import _supabase_config, get_platform_analytics

bp = Blueprint("creator", __name__)

_request_limiter = SimpleRateLimiter(max_tokens=60, refill_per_second=1.0)
_login_limiter = SimpleRateLimiter(max_tokens=10, refill_per_second=0.1)

_TOKEN_SALT = "hcl-creator-dashboard"

# Verified for unknown usernames too, so login latency does not reveal
# whether the username exists.
_DUMMY_HASH = generate_password_hash("creator-timing-equalizer")


def _configured_key() -> str:
    return current_app.config.get("CREATOR_DASHBOARD_KEY", "") or ""


def _configured_username() -> str:
    return current_app.config.get("CREATOR_USERNAME", "") or ""


def _configured_password_hash() -> str:
    return current_app.config.get("CREATOR_PASSWORD_HASH", "") or ""


def _session_seconds() -> int:
    try:
        hours = int(current_app.config.get("CREATOR_SESSION_HOURS", 12))
    except (TypeError, ValueError):
        hours = 12
    return max(1, hours) * 3600


def _credentials_configured() -> bool:
    return bool(_configured_username()) and bool(_configured_password_hash())


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=_TOKEN_SALT)


def _issue_token(username: str) -> str:
    return _serializer().dumps({"u": username})


def _token_username(token: str) -> str | None:
    try:
        payload = _serializer().loads(token, max_age=_session_seconds())
    except (BadSignature, SignatureExpired):
        return None
    username = payload.get("u") if isinstance(payload, dict) else None
    return username if isinstance(username, str) else None


def _bearer_token() -> str:
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return ""


def _authorised() -> bool:
    configured_key = _configured_key()
    if configured_key:
        provided_key = request.headers.get("X-Creator-Key", "")
        if provided_key and hmac.compare_digest(provided_key, configured_key):
            return True

    token = _bearer_token() or request.headers.get("X-Creator-Session", "")
    if not token:
        return False
    username = _token_username(token)
    expected = _configured_username()
    return bool(username and expected and hmac.compare_digest(username, expected))


@bp.post("/creator/login")
def login():
    remote = request.remote_addr or "unknown"
    if not _login_limiter.allow(remote):
        return jsonify({"error": "rate_limited"}), 429

    if not _credentials_configured():
        return jsonify({"error": "dashboard_not_configured"}), 401

    payload = request.get_json(silent=True) or {}
    username = payload.get("username")
    password = payload.get("password")
    if not isinstance(username, str) or not isinstance(password, str):
        return jsonify({"error": "invalid_credentials"}), 401

    # Compare both fields so a wrong username and a wrong password take the
    # same path; never reveal which one failed. The password is verified
    # against a scrypt hash, and the hash check runs even for a wrong username
    # so response timing stays uniform.
    password_hash = _configured_password_hash() or _DUMMY_HASH
    user_ok = hmac.compare_digest(username.strip(), _configured_username())
    pass_ok = check_password_hash(password_hash, password)
    if not (user_ok and pass_ok):
        return jsonify({"error": "invalid_credentials"}), 401

    return jsonify(
        {
            "token": _issue_token(_configured_username()),
            "expires_in": _session_seconds(),
        }
    )


def _build_insights_payload(*, refresh: bool = False, generate_review: bool = False) -> dict:
    try:
        days = int(request.args.get("days", 7))
    except (TypeError, ValueError):
        days = 7
    days = max(1, min(days, 90))

    mode = (request.args.get("mode") or "").strip().upper()
    if mode not in ("SOLO", "TEAM"):
        mode = None

    # Fetch Supabase Storage analytics (visits, feedback, matches, AI reviews)
    # first so any completed matches stored in Supabase are imported into
    # lifetime match_history before computing lifetime & windowed aggregates.
    analytics = get_platform_analytics(force=refresh)
    supabase_matches = analytics.get("matches") or []
    if supabase_matches:
        history_rows = supabase_matches_to_history_rows(supabase_matches)
        if history_rows:
            sqlite_repo.import_match_history(history_rows)

    payload = get_creator_insights(
        days, mode=mode, date=request.args.get("date") or None
    )
    merge_supabase_matches_into_insights(payload, supabase_matches)

    local_feedback = sqlite_repo.list_feedback_reports(limit=100)
    payload["feedback"] = merge_feedback(analytics["feedback"], local_feedback)
    payload["visits"] = analytics["visits"]
    payload["analytics_source"] = analytics["source"]
    payload["analytics_updated_at"] = analytics["updated_at"]
    payload["ai_reviews"] = get_ai_review_bundle(
        payload,
        force_new=generate_review,
        remote_reviews=analytics.get("ai_reviews") or [],
    )
    _, _, bucket_name = _supabase_config()
    if "storage" in payload:
        payload["storage"]["supabase_bucket"] = bucket_name
        payload["storage"]["supabase_matches"] = len(supabase_matches)
        payload["storage"]["supabase_ai_reviews"] = len(analytics.get("ai_reviews") or [])
    return payload


@bp.get("/creator/insights")
def insights():
    remote = request.remote_addr or "unknown"
    if not _request_limiter.allow(remote):
        return jsonify({"error": "rate_limited"}), 429

    if not _authorised():
        if not _credentials_configured() and not _configured_key():
            return jsonify({"error": "dashboard_not_configured"}), 401
        return jsonify({"error": "unauthorized"}), 401

    refresh = (request.args.get("refresh") or "").strip() in ("1", "true", "yes")
    payload = _build_insights_payload(refresh=refresh, generate_review=False)
    return jsonify(payload)


@bp.post("/creator/ai-review")
def create_ai_review():
    remote = request.remote_addr or "unknown"
    if not _request_limiter.allow(remote):
        return jsonify({"error": "rate_limited"}), 429

    if not _authorised():
        if not _credentials_configured() and not _configured_key():
            return jsonify({"error": "dashboard_not_configured"}), 401
        return jsonify({"error": "unauthorized"}), 401

    payload = _build_insights_payload(refresh=False, generate_review=True)
    return jsonify(payload["ai_reviews"]), 201
