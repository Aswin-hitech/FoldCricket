"""
AI Review & Feedback Aggregation service for the Creator Dashboard.

1. Merges durable local SQLite feedback reports with Supabase Storage analytics
   so player reviews are always visible even when Supabase is unconfigured or slow.
2. Generates and stores structured AI platform reviews analyzing match stats,
   1-10 pick balance, completion reliability, traffic funnel, and player review
   sentiment. Uses Gemini if ``GEMINI_API_KEY`` is configured, with a rich
   deterministic analyst fallback so reviews always work out of the box.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request
import uuid
from collections import Counter
from datetime import datetime
from typing import Any, Optional

from ..repositories import sqlite as sqlite_repo

logger = logging.getLogger("creator_ai_review")


def _feedback_dedupe_key(entry: dict) -> tuple:
    created = str(entry.get("created_at") or "")[:16]  # minute precision across local/supabase
    return (
        str(entry.get("player_name") or "").strip().lower(),
        entry.get("rating"),
        str(entry.get("feedback_text") or "").strip().lower()[:120],
        str(entry.get("room_code") or "").strip().upper(),
        created,
    )


def merge_feedback(remote_feedback: dict, local_reports: list[dict]) -> dict:
    """Combine Supabase feedback summary with durable local feedback reports."""
    if not local_reports:
        return remote_feedback

    remote_recent = list(remote_feedback.get("recent") or [])
    seen = {_feedback_dedupe_key(item) for item in remote_recent}

    local_only: list[dict] = []
    for item in local_reports:
        key = _feedback_dedupe_key(item)
        if key in seen:
            continue
        seen.add(key)
        local_only.append(item)

    if not local_only and remote_feedback.get("total", 0) > 0:
        return remote_feedback

    combined_recent = remote_recent + local_only
    combined_recent.sort(
        key=lambda item: str(item.get("created_at") or ""),
        reverse=True,
    )

    # Start from remote totals if Supabase returned docs beyond recent window;
    # otherwise compute exact counts from combined items.
    remote_total = int(remote_feedback.get("total") or 0)
    if remote_total > len(remote_recent):
        dist = {str(r): int((remote_feedback.get("rating_distribution") or {}).get(str(r), 0)) for r in range(1, 6)}
        cat_counts: Counter[str] = Counter(
            {c["name"]: int(c["count"]) for c in (remote_feedback.get("categories") or []) if c.get("name")}
        )
        rating_sum = 0
        rating_count = 0
        for star_str, cnt in dist.items():
            rating_sum += int(star_str) * cnt
            rating_count += cnt
        for item in local_only:
            r = item.get("rating")
            if isinstance(r, int) and 1 <= r <= 5:
                dist[str(r)] = dist.get(str(r), 0) + 1
                rating_sum += r
                rating_count += 1
            for cat in item.get("categories") or []:
                cat_counts[cat] += 1
        total = remote_total + len(local_only)
    else:
        dist = {str(r): 0 for r in range(1, 6)}
        cat_counts = Counter()
        rating_sum = 0
        rating_count = 0
        for item in combined_recent:
            r = item.get("rating")
            if isinstance(r, int) and 1 <= r <= 5:
                dist[str(r)] += 1
                rating_sum += r
                rating_count += 1
            for cat in item.get("categories") or []:
                cat_counts[cat] += 1
        total = len(combined_recent)

    last_at = remote_feedback.get("last_at")
    if combined_recent:
        newest = combined_recent[0].get("created_at")
        if newest and (not last_at or str(newest) > str(last_at)):
            last_at = newest

    return {
        "total": total,
        "average_rating": round(rating_sum / rating_count, 2) if rating_count else None,
        "rating_distribution": dist,
        "categories": [
            {"name": name, "count": count}
            for name, count in cat_counts.most_common(10)
        ],
        "recent": combined_recent[:100],
        "last_at": last_at,
        "sampled": bool(remote_feedback.get("sampled")),
    }


def _grade_for_score(score: int) -> str:
    if score >= 92:
        return "A+"
    if score >= 85:
        return "A"
    if score >= 76:
        return "B+"
    if score >= 68:
        return "B"
    if score >= 55:
        return "C"
    return "D"


def _analyze_sentiment(feedback: dict) -> dict:
    dist = feedback.get("rating_distribution") or {}
    positive = int(dist.get("5", 0)) + int(dist.get("4", 0))
    neutral = int(dist.get("3", 0))
    critical = int(dist.get("2", 0)) + int(dist.get("1", 0))
    themes = [c["name"] for c in (feedback.get("categories") or [])[:4]]
    return {
        "positive": positive,
        "neutral": neutral,
        "critical": critical,
        "average_rating": feedback.get("average_rating"),
        "top_themes": themes,
    }


def _optional_gemini_narrative(context_summary: dict) -> Optional[tuple[str, str]]:
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key:
        return None
    model = os.getenv("GEMINI_REVIEW_MODEL", "gemini-2.0-flash").strip() or "gemini-2.0-flash"
    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        f"?key={api_key}"
    )
    prompt = (
        "You are the lead product & game analyst for FoldCricket (real-time 1-10 hand cricket). "
        "Given this JSON telemetry snapshot, return strict JSON with keys 'headline' (<= 12 words) "
        "and 'summary' (2-3 crisp sentences citing concrete numbers). Snapshot:\n"
        + json.dumps(context_summary)
    )
    body = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
        }
    ).encode("utf-8")
    try:
        req = urllib.request.Request(
            endpoint,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text = raw["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        headline = str(parsed.get("headline") or "").strip()[:140]
        summary = str(parsed.get("summary") or "").strip()[:600]
        if headline and summary:
            return headline, summary
    except Exception as exc:
        logger.debug("Gemini narrative skipped, using analytical engine: %s", exc)
    return None


def generate_ai_review(payload: dict, *, persist: bool = True) -> dict:
    """Analyze live + lifetime stats, insights, and reviews into a stored AI review."""
    totals = payload.get("totals") or {}
    lifetime = payload.get("lifetime") or {}
    community = payload.get("community") or {}
    feedback = payload.get("feedback") or {}
    visits = payload.get("visits") or {}
    delivery_mix = payload.get("delivery_mix") or {}
    wicket_mix = payload.get("wicket_mix") or {}
    hourly = payload.get("hourly") or []
    filters = payload.get("filters") or {}

    window_days = int(payload.get("days") or 7)
    matches = int(totals.get("matches") or 0)
    completed = int(totals.get("completed_matches") or 0)
    deliveries = int(totals.get("deliveries") or 0)
    dead_balls = int(totals.get("dead_balls") or 0)
    runs = int(totals.get("runs") or 0)
    solo = int(totals.get("solo_matches") or 0)
    team = int(totals.get("team_matches") or 0)
    avg_mins = totals.get("avg_match_minutes")

    life_started = int(lifetime.get("games_started") or 0)
    life_completed = int(lifetime.get("games_completed") or 0)
    life_completion_rate = (life_completed / life_started) if life_started else None
    window_completion_rate = totals.get("completion_rate")
    completion_rate = window_completion_rate if window_completion_rate is not None else life_completion_rate

    dead_rate = totals.get("dead_ball_rate")
    if dead_rate is None and lifetime.get("deliveries"):
        dead_rate = int(lifetime.get("dead_balls") or 0) / int(lifetime["deliveries"])

    avg_rating = feedback.get("average_rating")
    fb_total = int(feedback.get("total") or 0)
    sentiment = _analyze_sentiment(feedback)

    # Compute health score (0-100) from real signals
    score = 72
    if completion_rate is not None:
        score += round((completion_rate - 0.7) * 35)
    if dead_rate is not None:
        score -= round(max(0.0, dead_rate - 0.08) * 65)
        if dead_rate <= 0.06 and deliveries >= 5:
            score += 4
    if avg_rating is not None:
        score += round((avg_rating - 3.6) * 10)
    if int(community.get("accounts") or 0) > 0:
        score += 3
    if life_completed > 0:
        score += 3
    health_score = max(35, min(99, int(score)))
    grade = _grade_for_score(health_score)

    # Pick distribution (1..10)
    pick_counts = {str(p): int(delivery_mix.get(str(p), 0)) for p in range(1, 11)}
    scoring_balls = sum(pick_counts.values())
    top_pick = max(pick_counts.items(), key=lambda kv: kv[1])[0] if scoring_balls else None
    high_pick_share = (
        sum(pick_counts[str(p)] for p in range(7, 11)) / scoring_balls
        if scoring_balls
        else 0.0
    )
    deadliest_pick = None
    if wicket_mix:
        best_w = max(wicket_mix.items(), key=lambda kv: int(kv[1] or 0))
        if int(best_w[1] or 0) > 0:
            deadliest_pick = best_w[0]

    # Peak hour
    peak_hour = None
    if hourly:
        best_h = max(hourly, key=lambda h: int(h.get("deliveries") or 0))
        if int(best_h.get("deliveries") or 0) > 0:
            peak_hour = int(best_h["hour"])

    # Highlights
    highlights: list[dict[str, str]] = []

    # 1. Completion & Match Reliability
    comp_pct = f"{round(completion_rate * 100)}%" if completion_rate is not None else "—"
    comp_status = (
        "strong"
        if completion_rate is not None and completion_rate >= 0.75
        else "watch"
        if completion_rate is not None and completion_rate >= 0.5
        else "action"
        if completion_rate is not None
        else "watch"
    )
    highlights.append(
        {
            "id": "completion",
            "area": "Match Reliability",
            "title": "Completion & Finish Rate",
            "status": comp_status,
            "metric": f"{comp_pct} finished",
            "detail": (
                f"{completed}/{matches} matches finished in the {window_days}d window "
                f"({life_completed}/{life_started} all-time"
                + (f", avg {avg_mins} min" if avg_mins is not None else "")
                + ")."
            ),
        }
    )

    # 2. Pick Meta & Pace
    dead_pct = f"{round(dead_rate * 100, 1)}%" if dead_rate is not None else "0%"
    pace_status = (
        "strong"
        if (dead_rate or 0) <= 0.12
        else "watch"
        if (dead_rate or 0) <= 0.25
        else "action"
    )
    meta_detail = (
        f"Pick #{top_pick} leads scoring ({round(high_pick_share * 100)}% of runs come from 7–10 picks)"
        if top_pick
        else "Waiting for committed deliveries to map 1–10 pick balance"
    )
    if deadliest_pick:
        meta_detail += f"; #{deadliest_pick} triggers the most wickets"
    meta_detail += f". Dead-ball rate is {dead_pct} ({dead_balls} timeouts)."
    highlights.append(
        {
            "id": "gameplay",
            "area": "Gameplay Balance",
            "title": "1–10 Pick Meta & Tempo",
            "status": pace_status,
            "metric": f"Top #{top_pick}" if top_pick else f"{deliveries} balls",
            "detail": meta_detail,
        }
    )

    # 3. Player Reviews & Sentiment
    bug_reports = sum(
        1
        for entry in (feedback.get("recent") or [])
        if any("bug" in c.lower() for c in (entry.get("categories") or []))
    )
    fb_status = (
        "strong"
        if avg_rating is not None and avg_rating >= 4.0 and bug_reports == 0
        else "action"
        if (avg_rating is not None and avg_rating < 3.2) or bug_reports >= 2
        else "watch"
    )
    highlights.append(
        {
            "id": "sentiment",
            "area": "Player Reviews",
            "title": "Sentiment & Feedback Pulse",
            "status": fb_status,
            "metric": f"{avg_rating:.1f}/5 ({fb_total})" if avg_rating is not None else f"{fb_total} reviews",
            "detail": (
                f"{sentiment['positive']} positive, {sentiment['neutral']} neutral, {sentiment['critical']} critical reviews"
                + (f"; {bug_reports} bug-tagged report(s)." if bug_reports else ".")
                if fb_total
                else "No player reviews submitted yet — encourage post-match reports on the Result screen."
            ),
        }
    )

    # 4. Traffic & Community
    total_visits = int(visits.get("total_visits") or 0)
    unique_visitors = int(visits.get("unique_visitors") or 0)
    accounts = int(community.get("accounts") or 0)
    online_now = int(community.get("online_accounts") or 0)
    growth_status = "strong" if (total_visits > 0 or accounts > 0) and (matches > 0 or life_completed > 0) else "watch"
    highlights.append(
        {
            "id": "growth",
            "area": "Traffic & Community",
            "title": "Visitors, Accounts & Peak Hour",
            "status": growth_status,
            "metric": f"{unique_visitors} unique · {accounts} accts",
            "detail": (
                f"{total_visits} total visits ({visits.get('visits_today', 0)} today), "
                f"{online_now} online now, {community.get('friendships', 0)} friendships"
                + (f", peak activity at {peak_hour:02d}:00 UTC." if peak_hour is not None else ".")
            ),
        }
    )

    # Recommendations
    recommendations: list[dict[str, str]] = []
    if bug_reports > 0:
        recommendations.append(
            {
                "priority": "P1",
                "title": "Triage bug-tagged player reviews",
                "rationale": f"{bug_reports} player review(s) flagged a bug. Filter Player Reviews by 'Found a Bug' and inspect the referenced room codes.",
            }
        )
    if dead_rate is not None and dead_rate > 0.15 and deliveries >= 4:
        recommendations.append(
            {
                "priority": "P1",
                "title": "Reduce dead-ball timeouts",
                "rationale": f"Dead-ball rate is {round(dead_rate * 100, 1)}% ({dead_balls} of {deliveries} balls). Consider an audio/visual countdown cue at 5s remaining.",
            }
        )
    if completion_rate is not None and completion_rate < 0.7 and (matches >= 2 or life_started >= 2):
        recommendations.append(
            {
                "priority": "P1",
                "title": "Investigate unfinished matches",
                "rationale": f"Match completion is {round(completion_rate * 100)}%. Check reconnect grace UX and lobby abandonment before first ball.",
            }
        )
    if (solo + team) >= 2 and team == 0:
        recommendations.append(
            {
                "priority": "P2",
                "title": "Boost Team mode adoption",
                "rationale": "100% of recent matches are Solo 1v1. Highlight Team mode invites on the landing screen and friend cards.",
            }
        )
    if fb_total < 3:
        recommendations.append(
            {
                "priority": "P2",
                "title": "Gather more post-match reviews",
                "rationale": f"Only {fb_total} review(s) recorded so far. Surface a quick 1-tap star rating banner on the Result page.",
            }
        )
    if not recommendations:
        recommendations.append(
            {
                "priority": "P3",
                "title": "Keep monitoring peak hours & pick meta",
                "rationale": "Completion, timeout rate, and player sentiment are healthy. Track 7–10 high-risk picks and weekend spikes.",
            }
        )

    # Deterministic headline & summary
    if life_started == 0 and fb_total == 0:
        headline = "Platform ready — awaiting first recorded match telemetry"
        summary = (
            f"All storage pipelines (match history, feedback reports, and AI reviews) are active. "
            f"{total_visits} visit(s) and {accounts} registered account(s) are tracked so far."
        )
    else:
        headline = (
            f"Grade {grade} ({health_score}/100) · "
            f"{life_completed} completed game(s), {runs} runs in {window_days}d"
        )
        summary = (
            f"Across {window_days} days, {matches} match(es) produced {deliveries} committed deliveries and {runs} runs "
            f"(completion {comp_pct}, dead-ball rate {dead_pct}). "
            f"All-time ledger holds {life_completed} completed game(s) and {fb_total} player review(s)"
            + (f" averaging {avg_rating:.1f}/5 stars." if avg_rating is not None else ".")
        )

    engine = "analyst"
    gemini_out = _optional_gemini_narrative(
        {
            "window_days": window_days,
            "health_score": health_score,
            "grade": grade,
            "matches": matches,
            "completed": completed,
            "deliveries": deliveries,
            "runs": runs,
            "dead_ball_rate": dead_rate,
            "lifetime_completed": life_completed,
            "avg_rating": avg_rating,
            "feedback_total": fb_total,
            "top_pick": top_pick,
            "accounts": accounts,
            "total_visits": total_visits,
        }
    )
    if gemini_out:
        headline, summary = gemini_out
        engine = "gemini"

    review = {
        "id": str(uuid.uuid4()),
        "window_days": window_days,
        "mode_filter": filters.get("mode"),
        "health_score": health_score,
        "grade": grade,
        "engine": engine,
        "headline": headline,
        "summary": summary,
        "highlights": highlights,
        "recommendations": recommendations[:5],
        "sentiment": sentiment,
        "metrics_snapshot": {
            "matches": matches,
            "completed_matches": completed,
            "deliveries": deliveries,
            "runs": runs,
            "lifetime_completed": life_completed,
            "feedback_total": fb_total,
            "average_rating": avg_rating,
            "total_visits": total_visits,
            "accounts": accounts,
        },
        "created_at": datetime.utcnow().isoformat() + "Z",
    }

    if persist:
        sqlite_repo.save_creator_ai_review(review)

    return review


def get_ai_review_bundle(payload: dict, *, force_new: bool = False) -> dict:
    """Return stored AI reviews, generating one automatically if none exist or forced."""
    history = sqlite_repo.list_creator_ai_reviews(limit=12)
    if force_new or not history:
        latest = generate_ai_review(payload, persist=True)
        history = sqlite_repo.list_creator_ai_reviews(limit=12)
    else:
        latest = history[0]
    return {
        "latest": latest,
        "history": history,
        "total_stored": len(history),
    }
