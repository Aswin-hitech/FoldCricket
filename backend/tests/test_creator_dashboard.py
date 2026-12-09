"""
Creator dashboard: aggregate insights and access control.
"""

from datetime import datetime, timedelta

import pytest

from app import create_app
from app.api import creator as creator_api
from app.domain.models import Delivery, DeliveryResult, InningsPhase, Match
from app.repositories import memory as repo
from app.repositories.insights import get_creator_insights
from app.repositories.sqlite import _get_connection
from app.services import room_service


@pytest.fixture(autouse=True)
def clean_memory():
    repo.clear_all()
    creator_api._request_limiter._buckets.clear()
    creator_api._login_limiter._buckets.clear()


@pytest.fixture
def app():
    application = create_app()
    application.config["TESTING"] = True
    return application


@pytest.fixture
def client(app):
    with app.test_client() as c:
        yield c


def _seed_finished_match():
    host, _ = room_service.create_or_restore_player("DashHost", None)
    guest, _ = room_service.create_or_restore_player("DashGuest", None)
    room, _ = room_service.create_room(host, "TEAM", 2, wickets=2)
    room_service.join_room(guest, room.join_code)

    match = Match(
        room_id=room.id,
        overs=2,
        wickets=2,
        team_a_name="DashHost's Team",
        team_b_name="DashGuest's Team",
    )
    match.winner = "A"
    match.team_a_runs = 7
    match.team_a_wickets = 1
    match.team_b_runs = 5
    match.team_b_wickets = 2
    repo.save_match(match)

    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=0,
            batter_pick=3,
            bowler_pick=5,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.RUNS,
            runs_scored=3,
            committed=True,
        )
    )
    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=1,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.TIMEOUT,
            runs_scored=0,
            committed=True,
        )
    )
    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=1,
            batter_pick=4,
            bowler_pick=2,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.RUNS,
            runs_scored=4,
            committed=True,
        )
    )
    return room, match, host, guest


def _seed_solo_match():
    host, _ = room_service.create_or_restore_player("SoloHost", None)
    guest, _ = room_service.create_or_restore_player("SoloGuest", None)
    room, _ = room_service.create_room(host, "SOLO", 2, wickets=1)
    room_service.join_room(guest, room.join_code)

    match = Match(
        room_id=room.id,
        overs=2,
        wickets=1,
        team_a_name="SoloHost's Team",
        team_b_name="SoloGuest's Team",
    )
    match.winner = "A"
    match.team_a_runs = 6
    match.team_a_wickets = 0
    match.team_b_runs = 2
    match.team_b_wickets = 1
    repo.save_match(match)

    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=0,
            batter_pick=6,
            bowler_pick=1,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.RUNS,
            runs_scored=6,
            committed=True,
        )
    )
    return room, match, host, guest


def test_insights_aggregate_players_matches_and_deliveries():
    _seed_finished_match()

    data = get_creator_insights(7)
    totals = data["totals"]

    assert totals["players"] == 2
    assert totals["matches"] == 1
    assert totals["completed_matches"] == 1
    assert totals["completion_rate"] == 1.0
    assert totals["live_rooms"] == 1
    assert totals["deliveries"] == 3
    assert totals["dead_balls"] == 1
    assert totals["dead_ball_rate"] == pytest.approx(0.333, abs=0.001)
    assert totals["runs"] == 7
    assert totals["team_matches"] == 1
    assert totals["solo_matches"] == 0

    assert data["delivery_mix"]["3"] == 1
    assert data["delivery_mix"]["4"] == 1
    assert data["delivery_mix"]["dead"] == 1
    assert len(data["activity"]) == 7
    assert data["activity"][-1]["matches"] == 1
    assert data["recent_matches"][0]["join_code"]
    assert data["recent_matches"][0]["duration_minutes"] is not None
    assert [b["name"] for b in data["top_batters"]] == ["DashHost"]

    lifetime = data["lifetime"]
    assert lifetime["games_started"] == 1
    assert lifetime["games_completed"] == 1
    assert lifetime["team_games"] == 1
    assert lifetime["solo_games"] == 0
    assert lifetime["runs"] == 12
    assert lifetime["deliveries"] == 3
    assert lifetime["dead_balls"] == 1
    assert lifetime["highest_team_score"]["runs"] == 7
    assert lifetime["highest_team_score"]["team"] == "DashHost's Team"
    assert lifetime["highest_total"]["total"] == 12
    assert lifetime["biggest_win"]["margin"] == 2
    assert lifetime["closest_game"]["margin"] == 2
    assert len(lifetime["closest_games"]) == 1
    assert lifetime["closest_games"][0]["margin"] == 2
    assert lifetime["recent_completed"][0]["join_code"]
    assert data["community"]["accounts"] == 0


def test_closest_victories_lists_last_5_wins_only_through_runs():
    host, _ = room_service.create_or_restore_player("RunsHost", None)
    guest, _ = room_service.create_or_restore_player("RunsGuest", None)
    room, _ = room_service.create_room(host, "SOLO", 2, wickets=1)

    now = datetime.utcnow()
    cases = [
        # (match_id, a_runs, b_runs, winner, summary)
        ("w-wickets", 10, 11, "B", "Guest won by 1 wicket"),
        ("w-forfeit", 4, 5, "B", "Guest wins by forfeit (opponent disconnected)"),
        ("r-1a", 12, 11, "A", "Host won by 1 run"),
        ("r-1b", 15, 14, "A", "Host won by 1 run"),
        ("r-2", 14, 12, "A", "Host won by 2 runs"),
        ("r-3", 10, 13, "B", "Guest won by 3 runs"),
        ("r-4", 18, 14, "A", "Host won by 4 runs"),
        ("r-6", 20, 14, "A", "Host won by 6 runs"),
    ]
    for idx, (mid, ar, br, winner, summary) in enumerate(cases):
        m = Match(
            id=mid,
            room_id=room.id,
            overs=2,
            wickets=1,
            team_a_name="Host Team",
            team_b_name="Guest Team",
            team_a_runs=ar,
            team_b_runs=br,
            winner=winner,
            result_summary=summary,
            created_at=now - timedelta(minutes=20 - idx),
        )
        repo.save_match(m)

    lifetime = get_creator_insights(7)["lifetime"]
    closest = lifetime["closest_games"]
    assert len(closest) == 5
    margins = [c["margin"] for c in closest]
    assert margins == [1, 1, 2, 3, 4]
    # Wicket and forfeit wins must never appear even with 1-run score difference
    assert all(c["winner_name"] in ("Host Team", "Guest Team") for c in closest)
    assert lifetime["closest_game"]["margin"] == 1


def test_lifetime_stats_survive_the_hourly_purge():
    _seed_finished_match()

    repo.purge_stale_data(max_age_seconds=0)

    data = get_creator_insights(7)
    # The live report is empty because rooms/matches were purged…
    assert data["totals"]["matches"] == 0
    assert data["totals"]["deliveries"] == 0
    # …but the all-time history keeps the completed game and its scoreline.
    lifetime = data["lifetime"]
    assert lifetime["games_started"] == 1
    assert lifetime["games_completed"] == 1
    assert lifetime["runs"] == 12
    assert lifetime["deliveries"] == 3
    assert lifetime["dead_balls"] == 1
    assert lifetime["highest_team_score"]["runs"] == 7


def _insert_stats_only_match(match_id="legacy-match", room_id="legacy-room"):
    """A completed game that survives only in the per-player stats rows."""
    now = datetime.utcnow()
    with _get_connection() as conn:
        for index, (runs, balls) in enumerate(((6, 2), (2, 1))):
            conn.execute(
                """
                INSERT INTO user_match_stats (
                    id, user_id, match_id, room_id, mode, team, result, opponent_name,
                    runs_scored, wickets_taken, wickets_lost, balls_faced, balls_bowled,
                    dead_balls, super_over, overs, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"stat-{index}",
                    f"user-{index}",
                    match_id,
                    room_id,
                    "SOLO",
                    "A" if index == 0 else "B",
                    "WIN" if index == 0 else "LOSS",
                    "Opponent",
                    runs,
                    0,
                    0,
                    balls,
                    0,
                    0,
                    0,
                    2,
                    (now - timedelta(minutes=5 - index)).isoformat(),
                ),
            )


def test_stats_only_completed_games_are_counted_without_inventing_a_scorecard():
    _insert_stats_only_match()

    from app.repositories import sqlite as sqlite_repo

    sqlite_repo.backfill_match_history()
    # Re-running the backfill must not double-count the recovered match.
    sqlite_repo.backfill_match_history()

    lifetime = get_creator_insights(7)["lifetime"]
    assert lifetime["games_started"] == 1
    assert lifetime["games_completed"] == 1
    assert lifetime["unfinished"] == 0
    assert lifetime["legacy_games"] == 1
    assert lifetime["solo_games"] == 1
    assert lifetime["ties"] == 0
    assert lifetime["runs"] == 8
    assert lifetime["deliveries"] == 3
    # No scoreline exists for this game, so nothing may be presented as one.
    assert lifetime["highest_team_score"] is None
    assert lifetime["highest_total"] is None
    assert lifetime["biggest_win"] is None
    assert lifetime["closest_game"] is None
    assert lifetime["recent_completed"] == []


def test_unfinished_matches_are_counted_separately_from_completed_games():
    room, _, _, _ = _seed_finished_match()
    abandoned = Match(
        room_id=room.id,
        overs=2,
        wickets=2,
        team_a_name="Half Team",
        team_b_name="Other Half",
    )
    repo.save_match(abandoned)

    lifetime = get_creator_insights(7)["lifetime"]
    assert lifetime["games_started"] == 2
    assert lifetime["games_completed"] == 1
    assert lifetime["unfinished"] == 1
    assert lifetime["legacy_games"] == 0
    assert lifetime["runs"] == 12


def test_mode_filter_narrows_matches_deliveries_and_leaderboards():
    _seed_finished_match()
    _seed_solo_match()

    team = get_creator_insights(7, mode="TEAM")
    assert team["filters"]["mode"] == "TEAM"
    assert team["totals"]["matches"] == 1
    assert team["totals"]["team_matches"] == 1
    assert team["totals"]["solo_matches"] == 0
    assert team["totals"]["deliveries"] == 3
    assert team["delivery_mix"]["dead"] == 1

    solo = get_creator_insights(7, mode="SOLO")
    assert solo["filters"]["mode"] == "SOLO"
    assert solo["totals"]["matches"] == 1
    assert solo["totals"]["solo_matches"] == 1
    assert solo["totals"]["team_matches"] == 0
    assert solo["totals"]["deliveries"] == 1
    assert solo["totals"]["dead_balls"] == 0
    assert solo["delivery_mix"]["6"] == 1

    unfiltered = get_creator_insights(7)
    assert unfiltered["filters"]["mode"] is None
    assert unfiltered["totals"]["matches"] == 2


def test_date_filter_scopes_totals_but_keeps_the_full_trend():
    _seed_finished_match()
    today = datetime.utcnow().date().isoformat()

    data = get_creator_insights(7, date=today)
    assert data["filters"]["date"] == today
    assert data["totals"]["matches"] == 1
    assert data["totals"]["deliveries"] == 3
    # Trend context stays visible while the aggregate is sliced to one day.
    assert len(data["activity"]) == 7
    assert len(data["hourly"]) == 24
    assert sum(point["deliveries"] for point in data["hourly"]) == 3
    # Yesterday had no activity.
    assert data["previous"]["matches"] == 0


def test_invalid_filters_are_ignored():
    _seed_finished_match()
    data = get_creator_insights(7, mode="banana", date="not-a-day")
    assert data["filters"] == {"mode": None, "date": None}
    assert data["totals"]["matches"] == 1

    # Dates outside the visible window are dropped rather than 400ing.
    stale = get_creator_insights(7, date="2001-01-01")
    assert stale["filters"]["date"] is None


def _login(client, username="aswin_dashboard", password="12345678"):
    return client.post(
        "/api/creator/login", json={"username": username, "password": password}
    )


def _bearer(client) -> dict[str, str]:
    token = _login(client).get_json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_api_requires_a_login_even_from_loopback(client):
    _seed_finished_match()
    assert client.get("/api/creator/insights").status_code == 401

    response = client.get(
        "/api/creator/insights", environ_overrides={"REMOTE_ADDR": "203.0.113.9"}
    )
    assert response.status_code == 401
    assert response.get_json()["error"] == "unauthorized"

    authed = client.get("/api/creator/insights", headers=_bearer(client))
    assert authed.status_code == 200
    body = authed.get_json()
    assert body["totals"]["matches"] == 1
    assert body["analytics_source"] == "not_configured"
    assert body["feedback"]["total"] == 0
    assert body["visits"]["total_visits"] == 0


def test_community_stats_count_accounts_and_live_sessions():
    now = datetime.utcnow()
    with _get_connection() as conn:
        conn.execute(
            """
            INSERT INTO users (
                id, username, display_name, password_hash, friend_code, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ("u1", "creator_fan", "Creator Fan", "hash", "ABC234", now.isoformat(), now.isoformat()),
        )
        conn.execute(
            """
            INSERT INTO user_sessions (
                id, user_id, token_hash, created_at, last_used_at, expires_at
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                "s1",
                "u1",
                "token-hash",
                now.isoformat(),
                now.isoformat(),
                (now + timedelta(days=1)).isoformat(),
            ),
        )

    community = get_creator_insights(7)["community"]
    assert community["accounts"] == 1
    assert community["new_accounts_24h"] == 1
    assert community["new_accounts_7d"] == 1
    assert community["online_accounts"] == 1


def test_login_rejects_wrong_credentials_without_leaking_which_field(client):
    wrong_password = _login(client, password="letmein")
    assert wrong_password.status_code == 401
    assert wrong_password.get_json()["error"] == "invalid_credentials"

    wrong_username = _login(client, username="aswin")
    assert wrong_username.status_code == 401
    assert wrong_username.get_json()["error"] == "invalid_credentials"

    missing = client.post("/api/creator/login", json={"username": "aswin_dashboard"})
    assert missing.status_code == 401
    assert missing.get_json()["error"] == "invalid_credentials"


def test_login_token_is_signed_and_required(client):
    _seed_finished_match()
    tampered = _bearer(client)
    tampered["Authorization"] += "x"
    assert client.get("/api/creator/insights", headers=tampered).status_code == 401

    assert (
        client.get(
            "/api/creator/insights", headers={"Authorization": "Bearer not-a-token"}
        ).status_code
        == 401
    )


def test_login_is_rate_limited(client):
    for _ in range(10):
        assert _login(client, password="nope").status_code == 401
    blocked = _login(client, password="nope")
    assert blocked.status_code == 429
    assert blocked.get_json()["error"] == "rate_limited"


def test_api_still_accepts_the_automation_key(app, client):
    _seed_finished_match()
    app.config["CREATOR_DASHBOARD_KEY"] = "creator-secret"

    assert client.get("/api/creator/insights").status_code == 401
    assert (
        client.get(
            "/api/creator/insights", headers={"X-Creator-Key": "wrong"}
        ).status_code
        == 401
    )

    ok = client.get("/api/creator/insights", headers={"X-Creator-Key": "creator-secret"})
    assert ok.status_code == 200
    # A valid key works from any address.
    remote_ok = client.get(
        "/api/creator/insights",
        headers={"X-Creator-Key": "creator-secret"},
        environ_overrides={"REMOTE_ADDR": "203.0.113.9"},
    )
    assert remote_ok.status_code == 200


def test_api_clamps_the_range(client):
    headers = _bearer(client)

    response = client.get("/api/creator/insights?days=500", headers=headers)
    assert response.status_code == 200
    assert response.get_json()["days"] == 90

    bad = client.get("/api/creator/insights?days=abc", headers=headers)
    assert bad.status_code == 200
    assert bad.get_json()["days"] == 7


def test_delivery_mix_tracks_all_ten_picks_and_wickets():
    room, match, host, guest = _seed_solo_match()
    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=1,
            batter_pick=10,
            bowler_pick=3,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.RUNS,
            runs_scored=10,
            committed=True,
        )
    )
    repo.save_delivery(
        Delivery(
            match_id=match.id,
            innings=InningsPhase.FIRST,
            over_index=0,
            ball_index=2,
            batter_pick=8,
            bowler_pick=8,
            batter_id=host.id,
            bowler_id=guest.id,
            result=DeliveryResult.OUT,
            runs_scored=0,
            committed=True,
        )
    )

    data = get_creator_insights(7)
    assert data["delivery_mix"]["6"] == 1
    assert data["delivery_mix"]["10"] == 1
    assert data["delivery_mix"]["out"] == 1
    assert data["wicket_mix"]["8"] == 1
    assert data["top_bowlers"][0]["name"] == "SoloGuest"
    assert data["top_bowlers"][0]["wickets"] == 1


def test_feedback_and_ai_reviews_are_stored_and_returned_by_creator_api(client):
    _seed_finished_match()

    fb_res = client.post(
        "/api/feedback",
        json={
            "player_id": "p-1",
            "player_name": "TestReviewer",
            "rating": 5,
            "feedback_text": "Super responsive game!",
            "categories": ["⚡ Fast Real-time Sync"],
            "room_code": "ROOM99",
            "metadata": {"match_summary": "DashHost's Team won by 2 runs"},
        },
    )
    assert fb_res.status_code == 200

    headers = _bearer(client)
    insights_res = client.get("/api/creator/insights?refresh=1", headers=headers)
    assert insights_res.status_code == 200
    body = insights_res.get_json()

    assert body["feedback"]["total"] == 1
    assert body["feedback"]["average_rating"] == 5.0
    assert body["feedback"]["recent"][0]["player_name"] == "TestReviewer"
    assert body["feedback"]["recent"][0]["match_summary"] == "DashHost's Team won by 2 runs"
    assert body["storage"]["feedback_rows"] == 1
    assert body["storage"]["match_history_rows"] == 1

    ai_bundle = body["ai_reviews"]
    assert ai_bundle["total_stored"] >= 1
    assert ai_bundle["latest"]["health_score"] >= 35
    assert ai_bundle["latest"]["highlights"]

    gen_res = client.post("/api/creator/ai-review", headers=headers)
    assert gen_res.status_code == 201
    gen_body = gen_res.get_json()
    assert gen_body["total_stored"] >= 2
    assert len(gen_body["history"]) >= 2


def test_completed_match_syncs_to_supabase_and_fetches_back_after_purge(client, monkeypatch):
    from app.services import creator_ai_review, platform_analytics, supabase_logger

    room, match, host, guest = _seed_finished_match()
    uploaded: list[tuple[str, dict]] = []

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    monkeypatch.setenv("SUPABASE_BUCKET_NAME", "iplogs")

    def fake_upload(base, key, bucket, file_path, payload):
        assert bucket == "iplogs"
        uploaded.append((file_path, payload))
        return True

    monkeypatch.setattr(supabase_logger, "_upload_to_supabase_bucket", fake_upload)
    # Run async thread targets synchronously in test
    class _SyncThread:
        def __init__(self, target, args=(), daemon=True):
            self._target = target
            self._args = args
        def start(self):
            self._target(*self._args)

    monkeypatch.setattr(supabase_logger.threading, "Thread", _SyncThread)

    creator_ai_review.record_completed_match_analytics(room, match)

    match_uploads = [item for item in uploaded if item[0].startswith("matches/")]
    review_uploads = [item for item in uploaded if item[0].startswith("ai_reviews/")]
    assert len(match_uploads) == 1
    assert len(review_uploads) == 1
    match_doc = match_uploads[0][1]
    assert match_doc["match_id"] == match.id
    assert match_doc["delivery_mix"]["3"] == 1
    assert match_doc["delivery_mix"]["4"] == 1
    assert match_doc["delivery_mix"]["dead"] == 1
    assert match_doc["batters"][0]["name"] == "DashHost"

    # Wipe local SQLite completely to simulate fresh deploy / 1-hour purge
    repo.clear_all()
    platform_analytics.reset_cache()

    def fake_get_analytics(force=False):
        return {
            "source": "supabase",
            "updated_at": "2026-12-08T10:00:00Z",
            "feedback": {
                "total": 0,
                "average_rating": None,
                "rating_distribution": {str(r): 0 for r in range(1, 6)},
                "categories": [],
                "recent": [],
                "last_at": None,
                "sampled": False,
            },
            "visits": {
                "total_visits": 5,
                "unique_visitors": 2,
                "visits_today": 1,
                "unique_today": 1,
                "total_events": 5,
                "actions": [],
                "activity": [],
                "first_visit_at": None,
                "last_visit_at": None,
                "days_covered": 1,
                "truncated": False,
            },
            "matches": [match_doc],
            "ai_reviews": [review_uploads[0][1]],
        }

    monkeypatch.setattr(creator_api, "get_platform_analytics", fake_get_analytics)

    headers = _bearer(client)
    res = client.get("/api/creator/insights?refresh=1", headers=headers)
    assert res.status_code == 200
    body = res.get_json()

    # Reconstructed from Supabase after local SQLite purge!
    assert body["analytics_source"] == "supabase"
    assert body["lifetime"]["games_completed"] == 1
    assert body["lifetime"]["runs"] == 12
    assert body["totals"]["matches"] == 1
    assert body["totals"]["deliveries"] == 3
    assert body["totals"]["dead_balls"] == 1
    assert body["delivery_mix"]["3"] == 1
    assert body["delivery_mix"]["4"] == 1
    assert body["top_batters"][0]["name"] == "DashHost"
    assert body["recent_matches"][0]["id"] == match.id
    assert body["ai_reviews"]["total_stored"] >= 1
    assert body["storage"]["supabase_bucket"] == "iplogs"
    assert body["storage"]["supabase_matches"] == 1
    assert body["storage"]["supabase_ai_reviews"] == 1
