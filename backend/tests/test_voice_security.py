"""
Voice security and mutual-consent authorization tests.
"""

import pytest

from app.domain.models import RoomStatus
from app.repositories import memory as repo
from app.services import room_service


@pytest.fixture(autouse=True)
def clean_memory():
    repo._players.clear()
    repo._players_by_socket.clear()
    repo._players_by_session.clear()
    repo._rooms.clear()
    repo._rooms_by_code.clear()
    repo._memberships.clear()
    repo._matches.clear()
    repo._match_by_room.clear()
    repo._deliveries.clear()


def _set_voice_mode(room, player_id, mode, allowed=None):
    mem = repo.get_membership(room.id, player_id)
    mem.voice_mode = mode
    mem.allowed_recipients = allowed or []
    repo.save_membership(mem)


def test_room_voice_open_by_default_for_everyone():
    """Audio is room-wide by default: every member can both hear and reach
    every other member, teammates and opponents alike, with no consent step."""
    p1, _ = room_service.create_or_restore_player("TeamA_Player1", None)
    p2, _ = room_service.create_or_restore_player("TeamA_Player2", None)
    p3, _ = room_service.create_or_restore_player("TeamB_Player1", None)
    p4, _ = room_service.create_or_restore_player("TeamB_Player2", None)

    room, _ = room_service.create_room(p1, "TEAM", 4)
    room_service.join_room(p2, room.join_code)
    room_service.join_room(p3, room.join_code)
    room_service.join_room(p4, room.join_code)

    room_service.assign_team(room, p1, p1.id, "A")
    room_service.assign_team(room, p1, p2.id, "A")
    room_service.assign_team(room, p1, p3.id, "B")
    room_service.assign_team(room, p1, p4.id, "B")

    # Everyone reaches everyone by default, in both directions.
    for sender in (p1, p2, p3, p4):
        for target in (p1, p2, p3, p4):
            if sender.id == target.id:
                continue
            assert room_service.is_voice_signal_authorized(room, sender.id, target.id) is True

    # Self and strangers stay rejected.
    assert room_service.is_voice_signal_authorized(room, p1.id, p1.id) is False
    assert room_service.is_voice_signal_authorized(room, p1.id, "non_existent_player") is False


def test_manual_voice_controls_narrow_a_senders_audience():
    """The explicit controls still work: mute, team-only and custom allow-lists
    narrow who a sender reaches, and everyone else is unaffected."""
    p1, _ = room_service.create_or_restore_player("UserA", None)
    p2, _ = room_service.create_or_restore_player("UserB", None)
    p3, _ = room_service.create_or_restore_player("UserC", None)
    room, _ = room_service.create_room(p1, "TEAM", 3)
    room_service.join_room(p2, room.join_code)
    room_service.join_room(p3, room.join_code)
    room_service.assign_team(room, p1, p1.id, "A")
    room_service.assign_team(room, p1, p2.id, "A")
    room_service.assign_team(room, p1, p3.id, "B")

    # Muted: sender reaches nobody, but others still reach the sender.
    _set_voice_mode(room, p1.id, "MUTED")
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is False
    assert room_service.is_voice_signal_authorized(room, p1.id, p3.id) is False
    assert room_service.is_voice_signal_authorized(room, p2.id, p1.id) is True

    # Team-only: sender reaches teammates but not opponents.
    _set_voice_mode(room, p1.id, "TEAM_ONLY")
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is True
    assert room_service.is_voice_signal_authorized(room, p1.id, p3.id) is False

    # Custom allow-list: sender reaches only the listed recipients.
    _set_voice_mode(room, p1.id, "CUSTOM", [p3.id])
    assert room_service.is_voice_signal_authorized(room, p1.id, p3.id) is True
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is False

    # Back to the open default: everyone is reachable again.
    _set_voice_mode(room, p1.id, "EVERYONE")
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is True
    assert room_service.is_voice_signal_authorized(room, p1.id, p3.id) is True


def test_cleanup_player_voice_keeps_open_default():
    """Disconnect/team-change cleanup must not silently mute an open room."""
    p1, _ = room_service.create_or_restore_player("UserA", None)
    p2, _ = room_service.create_or_restore_player("UserB", None)
    room, _ = room_service.create_room(p1, "TEAM", 2)
    room_service.join_room(p2, room.join_code)
    room_service.assign_team(room, p1, p1.id, "A")
    room_service.assign_team(room, p1, p2.id, "B")

    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is True
    room_service.cleanup_player_voice(room.id, p1.id)
    # Open-by-default audio is untouched by consent-record cleanup.
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is True


def test_spectators_are_excluded_from_room_audio():
    """Watchers must not be able to join the call or receive player media."""
    p1, _ = room_service.create_or_restore_player("HostPlayer", None)
    p2, _ = room_service.create_or_restore_player("GuestPlayer", None)
    watcher, _ = room_service.create_or_restore_player("Watcher", None)
    room, _ = room_service.create_room(p1, "SOLO", 2)
    room_service.join_room(p2, room.join_code)
    room_service.join_room(watcher, room.join_code, as_spectator=True)

    # Players reach each other, but neither direction involves the spectator.
    assert room_service.is_voice_signal_authorized(room, p1.id, p2.id) is True
    assert room_service.is_voice_signal_authorized(room, p1.id, watcher.id) is False
    assert room_service.is_voice_signal_authorized(room, watcher.id, p1.id) is False
