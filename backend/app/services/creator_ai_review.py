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
from datetime import datetime, timedelta
from typing import Any, Optional

from ..domain.models import DeliveryResult
from ..repositories import memory as repo
from ..repositories import sqlite as sqlite_repo
from . import platform_analytics, supabase_logger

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


def get_ai_review_bundle(
    payload: dict,
    *,
    force_new: bool = False,
    remote_reviews: Optional[list[dict]] = None,
) -> dict:
    """Return stored AI reviews (SQLite + Supabase), generating one if empty or forced."""
    local_history = sqlite_repo.list_creator_ai_reviews(limit=12)
    merged = _merge_ai_review_lists(local_history, remote_reviews or [])

    if force_new or not merged:
        latest = generate_ai_review(payload, persist=True)
        supabase_logger.log_ai_review_to_supabase_async(latest)
        merged = _merge_ai_review_lists(
            sqlite_repo.list_creator_ai_reviews(limit=12), remote_reviews or []
        )
    else:
        latest = merged[0]
        # Import any Supabase-only AI reviews into local SQLite so local cache stays warm
        local_ids = {item.get("id") for item in local_history}
        for item in merged:
            if item.get("id") and item["id"] not in local_ids:
                try:
                    sqlite_repo.save_creator_ai_review(item)
                except Exception:
                    pass

    return {
        "latest": latest,
        "history": merged[:12],
        "total_stored": len(merged),
    }


def _merge_ai_review_lists(local_reviews: list[dict], remote_reviews: list[dict]) -> list[dict]:
    by_id: dict[str, dict] = {}
    for item in remote_reviews:
        if isinstance(item, dict) and item.get("id"):
            by_id[item["id"]] = item
    for item in local_reviews:
        if isinstance(item, dict) and item.get("id"):
            by_id[item["id"]] = item
    merged = list(by_id.values())
    merged.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return merged


def _naive_iso(value: Any) -> str:
    if isinstance(value, datetime):
        return value.isoformat()
    raw = str(value or "").strip()
    if raw.endswith("Z"):
        raw = raw[:-1]
    return raw


def _parse_iso(value: Any) -> Optional[datetime]:
    raw = _naive_iso(value)
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw)
    except ValueError:
        return None


def build_match_supabase_payload(
    room, match, members: list, deliveries: list, players_by_id: dict
) -> dict:
    """Build a complete, self-contained match analytics snapshot for Supabase Storage."""
    committed = [d for d in deliveries if getattr(d, "committed", False)]
    started_at = _naive_iso(getattr(match, "created_at", None)) or datetime.utcnow().isoformat()
    last_delivery_dt = max(
        (d.created_at for d in committed if getattr(d, "created_at", None)),
        default=None,
    )
    completed_at = _naive_iso(last_delivery_dt) if last_delivery_dt else datetime.utcnow().isoformat()

    started_dt = _parse_iso(started_at)
    completed_dt = _parse_iso(completed_at)
    duration_minutes = (
        round((completed_dt - started_dt).total_seconds() / 60, 1)
        if started_dt and completed_dt and completed_dt >= started_dt
        else None
    )

    delivery_mix = {str(p): 0 for p in range(1, 11)}
    wicket_mix = {str(p): 0 for p in range(1, 11)}
    hourly_deliveries: dict[str, int] = {}
    batters_map: dict[str, dict] = {}
    bowlers_map: dict[str, dict] = {}
    participant_names: set[str] = set()

    for m in members:
        p = players_by_id.get(m.player_id)
        if p and getattr(p, "display_name", None) and not getattr(m, "is_spectator", False):
            participant_names.add(p.display_name)

    dead_balls = 0
    outs = 0
    for d in committed:
        if getattr(d, "created_at", None):
            hour_key = f"{d.created_at.hour:02d}"
            hourly_deliveries[hour_key] = hourly_deliveries.get(hour_key, 0) + 1

        if d.result == DeliveryResult.TIMEOUT:
            dead_balls += 1
            continue

        batter = players_by_id.get(d.batter_id)
        bowler = players_by_id.get(d.bowler_id)
        batter_name = batter.display_name if batter else "Unknown"
        bowler_name = bowler.display_name if bowler else "Unknown"

        if d.batter_id:
            participant_names.add(batter_name)
            b_stat = batters_map.setdefault(
                d.batter_id,
                {"name": batter_name, "balls": 0, "runs": 0, "fours": 0, "sixes": 0, "outs": 0},
            )
            b_stat["balls"] += 1
            if d.result == DeliveryResult.RUNS:
                b_stat["runs"] += int(d.runs_scored or 0)
                if d.runs_scored == 4:
                    b_stat["fours"] += 1
                elif d.runs_scored == 6:
                    b_stat["sixes"] += 1
            elif d.result == DeliveryResult.OUT:
                b_stat["outs"] += 1

        if d.bowler_id:
            participant_names.add(bowler_name)
            bw_stat = bowlers_map.setdefault(
                d.bowler_id,
                {"name": bowler_name, "wickets": 0, "balls": 0, "runs_conceded": 0},
            )
            bw_stat["balls"] += 1
            if d.result == DeliveryResult.RUNS:
                bw_stat["runs_conceded"] += int(d.runs_scored or 0)
            elif d.result == DeliveryResult.OUT:
                bw_stat["wickets"] += 1

        if d.result == DeliveryResult.RUNS and d.batter_pick in range(1, 11):
            delivery_mix[str(d.batter_pick)] += 1
        elif d.result == DeliveryResult.OUT:
            outs += 1
            if d.batter_pick in range(1, 11):
                wicket_mix[str(d.batter_pick)] += 1

    delivery_mix["out"] = outs
    delivery_mix["dead"] = dead_balls

    mode_val = room.mode.value if hasattr(room.mode, "value") else str(room.mode)
    return {
        "match_id": match.id,
        "room_id": room.id,
        "join_code": room.join_code,
        "mode": mode_val,
        "overs": int(match.overs or room.overs or 0),
        "wickets": int(getattr(match, "wickets", None) or room.wickets or 0),
        "target": match.target,
        "is_super_over": bool(getattr(match, "is_super_over", False)),
        "team_a_name": match.team_a_name,
        "team_b_name": match.team_b_name,
        "team_a_runs": int(match.team_a_runs or 0),
        "team_a_wickets": int(match.team_a_wickets or 0),
        "team_b_runs": int(match.team_b_runs or 0),
        "team_b_wickets": int(match.team_b_wickets or 0),
        "winner": match.winner,
        "result_summary": match.result_summary,
        "deliveries": len(committed),
        "dead_balls": dead_balls,
        "outs": outs,
        "total_runs": int(match.team_a_runs or 0) + int(match.team_b_runs or 0),
        "duration_minutes": duration_minutes,
        "started_at": started_at,
        "completed_at": completed_at,
        "delivery_mix": delivery_mix,
        "wicket_mix": wicket_mix,
        "hourly_deliveries": hourly_deliveries,
        "batters": sorted(batters_map.values(), key=lambda x: (-x["runs"], x["balls"])),
        "bowlers": sorted(
            [b for b in bowlers_map.values() if b["wickets"] > 0],
            key=lambda x: (-x["wickets"], x["runs_conceded"]),
        ),
        "player_names": sorted(participant_names),
    }


def record_completed_match_analytics(room, match) -> None:
    """Sync completed match telemetry & an updated AI review to Supabase Storage."""
    if not match or not match.winner:
        return
    try:
        members = repo.get_room_members(room.id)
        deliveries = repo.get_deliveries(match.id)
        player_ids = {m.player_id for m in members}
        for d in deliveries:
            if d.batter_id:
                player_ids.add(d.batter_id)
            if d.bowler_id:
                player_ids.add(d.bowler_id)
        players_by_id = {pid: repo.get_player(pid) for pid in player_ids if pid}

        match_payload = build_match_supabase_payload(
            room, match, members, deliveries, players_by_id
        )
        supabase_logger.log_match_to_supabase_async(match_payload)
        platform_analytics.invalidate_cache()

        # Refresh and persist an AI review snapshot after match completion
        from ..repositories.insights import get_creator_insights

        insights_payload = get_creator_insights(7)
        insights_payload.pop("_live_match_ids", None)
        local_fb = sqlite_repo.list_feedback_reports(limit=100)
        insights_payload["feedback"] = merge_feedback(
            {"total": 0, "average_rating": None, "rating_distribution": {}, "categories": [], "recent": []},
            local_fb,
        )
        review = generate_ai_review(insights_payload, persist=True)
        supabase_logger.log_ai_review_to_supabase_async(review)
    except Exception as exc:
        logger.warning("Post-match analytics sync failed: %s", exc)


def supabase_matches_to_history_rows(supabase_matches: list[dict]) -> list[dict]:
    """Convert Supabase Storage match documents to ``match_history`` rows."""
    rows: list[dict] = []
    for item in supabase_matches:
        match_id = item.get("match_id")
        started_at = _naive_iso(item.get("started_at"))
        if not match_id or not started_at:
            continue
        rows.append(
            {
                "match_id": str(match_id),
                "room_id": str(item.get("room_id") or ""),
                "join_code": str(item.get("join_code") or ""),
                "mode": str(item.get("mode") or ""),
                "team_a_name": str(item.get("team_a_name") or "Team A"),
                "team_b_name": str(item.get("team_b_name") or "Team B"),
                "team_a_runs": int(item.get("team_a_runs") or 0),
                "team_a_wickets": int(item.get("team_a_wickets") or 0),
                "team_b_runs": int(item.get("team_b_runs") or 0),
                "team_b_wickets": int(item.get("team_b_wickets") or 0),
                "winner": item.get("winner"),
                "result_summary": item.get("result_summary"),
                "overs": int(item.get("overs") or 0),
                "target": item.get("target"),
                "deliveries": int(item.get("deliveries") or 0),
                "dead_balls": int(item.get("dead_balls") or 0),
                "total_runs": int(item.get("total_runs") or 0),
                "score_known": 1,
                "duration_known": 1 if item.get("completed_at") else 0,
                "started_at": started_at,
                "completed_at": _naive_iso(item.get("completed_at")) or None,
            }
        )
    return rows


def merge_supabase_matches_into_insights(
    payload: dict, supabase_matches: list[dict]
) -> None:
    """Fold Supabase-stored matches into windowed panels when purged from local SQLite."""
    live_ids = set(payload.pop("_live_match_ids", []) or [])
    if not supabase_matches:
        return

    days = int(payload.get("days") or 7)
    filters = payload.get("filters") or {}
    mode_filter = filters.get("mode")
    date_filter = filters.get("date")

    now = datetime.utcnow()
    window_start = (now - timedelta(days=days - 1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    if date_filter:
        selected_day = datetime.strptime(date_filter, "%Y-%m-%d")
        start_dt = selected_day
        end_dt = selected_day + timedelta(days=1)
        prev_start_dt = selected_day - timedelta(days=1)
        prev_end_dt = selected_day
    else:
        start_dt = now - timedelta(days=days)
        end_dt = None
        prev_start_dt = now - timedelta(days=days * 2)
        prev_end_dt = start_dt

    activity_by_date = {pt["date"]: pt for pt in (payload.get("activity") or [])}
    hourly_by_hour = {int(pt["hour"]): pt for pt in (payload.get("hourly") or [])}
    totals = payload["totals"]
    previous = payload["previous"]
    delivery_mix = payload["delivery_mix"]
    wicket_mix = payload.setdefault("wicket_mix", {str(p): 0 for p in range(1, 11)})

    batters_agg: dict[str, dict] = {
        b["name"]: dict(b) for b in (payload.get("top_batters") or []) if b.get("name")
    }
    bowlers_agg: dict[str, dict] = {
        b["name"]: dict(b) for b in (payload.get("top_bowlers") or []) if b.get("name")
    }
    recent_matches = list(payload.get("recent_matches") or [])
    recent_ids = {m.get("id") for m in recent_matches}

    extra_active_names: set[str] = set()
    added_recent = False

    for item in supabase_matches:
        mid = item.get("match_id")
        if not mid or mid in live_ids:
            continue
        item_mode = str(item.get("mode") or "").upper()
        if mode_filter and item_mode != mode_filter:
            continue

        started_dt = _parse_iso(item.get("started_at"))
        if not started_dt:
            continue
        day_key = started_dt.date().isoformat()
        deliveries_n = int(item.get("deliveries") or 0)
        dead_n = int(item.get("dead_balls") or 0)
        runs_n = int(item.get("total_runs") or 0)
        completed_flag = item.get("winner") is not None

        # Always add to window activity bars if within [window_start, now]
        if started_dt >= window_start and day_key in activity_by_date:
            pt = activity_by_date[day_key]
            pt["matches"] += 1
            if item_mode == "SOLO":
                pt["solo_matches"] += 1
            elif item_mode == "TEAM":
                pt["team_matches"] += 1
            pt["deliveries"] += deliveries_n
            pt["runs"] += runs_n
            pt["dead_balls"] += dead_n
            pt["batters"] += len(item.get("batters") or [])

        # Previous comparison window
        if prev_start_dt <= started_dt < prev_end_dt:
            previous["matches"] += 1
            if completed_flag:
                previous["completed_matches"] += 1
            previous["deliveries"] += deliveries_n
            previous["runs"] += runs_n
            previous["dead_balls"] += dead_n
            previous["active_players"] += len(item.get("batters") or [])
            continue

        # Active window / date slice
        in_slice = started_dt >= start_dt and (end_dt is None or started_dt < end_dt)
        if not in_slice:
            continue

        totals["matches"] += 1
        if completed_flag:
            totals["completed_matches"] += 1
        if item_mode == "SOLO":
            totals["solo_matches"] += 1
        elif item_mode == "TEAM":
            totals["team_matches"] += 1
        totals["deliveries"] += deliveries_n
        totals["runs"] += runs_n
        totals["dead_balls"] += dead_n

        for name in item.get("player_names") or []:
            if name:
                extra_active_names.add(str(name))

        # Hourly breakdown
        match_hour = started_dt.hour
        if match_hour in hourly_by_hour:
            hourly_by_hour[match_hour]["matches"] += 1
        for hour_str, cnt in (item.get("hourly_deliveries") or {}).items():
            try:
                hr = int(hour_str)
            except (TypeError, ValueError):
                continue
            if hr in hourly_by_hour:
                hourly_by_hour[hr]["deliveries"] += int(cnt or 0)

        # 1-10 pick mix & wicket mix
        item_mix = item.get("delivery_mix") or {}
        for p in range(1, 11):
            key = str(p)
            delivery_mix[key] = int(delivery_mix.get(key, 0)) + int(item_mix.get(key, 0))
        delivery_mix["out"] = int(delivery_mix.get("out", 0)) + int(item_mix.get("out", item.get("outs", 0)))
        delivery_mix["dead"] = int(delivery_mix.get("dead", 0)) + int(item_mix.get("dead", dead_n))

        item_wmix = item.get("wicket_mix") or {}
        for p in range(1, 11):
            key = str(p)
            wicket_mix[key] = int(wicket_mix.get(key, 0)) + int(item_wmix.get(key, 0))

        # Batters & bowlers
        for b in item.get("batters") or []:
            name = b.get("name") or "Unknown"
            agg = batters_agg.setdefault(
                name, {"name": name, "balls": 0, "runs": 0, "fours": 0, "sixes": 0, "outs": 0}
            )
            agg["balls"] += int(b.get("balls") or 0)
            agg["runs"] += int(b.get("runs") or 0)
            agg["fours"] = int(agg.get("fours") or 0) + int(b.get("fours") or 0)
            agg["sixes"] = int(agg.get("sixes") or 0) + int(b.get("sixes") or 0)
            agg["outs"] = int(agg.get("outs") or 0) + int(b.get("outs") or 0)

        for bw in item.get("bowlers") or []:
            name = bw.get("name") or "Unknown"
            agg = bowlers_agg.setdefault(
                name, {"name": name, "wickets": 0, "balls": 0, "runs_conceded": 0}
            )
            agg["wickets"] += int(bw.get("wickets") or 0)
            agg["balls"] = int(agg.get("balls") or 0) + int(bw.get("balls") or 0)
            agg["runs_conceded"] = int(agg.get("runs_conceded") or 0) + int(bw.get("runs_conceded") or 0)

        if mid not in recent_ids:
            recent_ids.add(mid)
            recent_matches.append(
                {
                    "id": mid,
                    "join_code": item.get("join_code") or "—",
                    "mode": item_mode or "SOLO",
                    "completed": completed_flag,
                    "team_a": item.get("team_a_name") or "Team A",
                    "team_b": item.get("team_b_name") or "Team B",
                    "team_a_score": f"{int(item.get('team_a_runs') or 0)}/{int(item.get('team_a_wickets') or 0)}",
                    "team_b_score": f"{int(item.get('team_b_runs') or 0)}/{int(item.get('team_b_wickets') or 0)}",
                    "winner": item.get("winner"),
                    "result_summary": item.get("result_summary"),
                    "overs": int(item.get("overs") or 0),
                    "deliveries": deliveries_n,
                    "dead_balls": dead_n,
                    "created_at": _naive_iso(item.get("started_at")),
                    "duration_minutes": item.get("duration_minutes"),
                }
            )
            added_recent = True

    if extra_active_names:
        totals["active_players"] += len(extra_active_names)
    totals["completion_rate"] = (
        round(totals["completed_matches"] / totals["matches"], 3)
        if totals["matches"]
        else None
    )
    totals["dead_ball_rate"] = (
        round(totals["dead_balls"] / totals["deliveries"], 3)
        if totals["deliveries"]
        else None
    )

    payload["top_batters"] = sorted(
        batters_agg.values(), key=lambda x: (-x["runs"], x["balls"])
    )[:8]
    payload["top_bowlers"] = sorted(
        bowlers_agg.values(), key=lambda x: (-x["wickets"], x.get("runs_conceded", 0))
    )[:8]
    if added_recent:
        recent_matches.sort(key=lambda m: str(m.get("created_at") or ""), reverse=True)
        payload["recent_matches"] = recent_matches[:25]
