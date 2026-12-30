"""Personal bests across runs: every run's finished battles in a few fields (GET /api/battles/records)."""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.domain.battle import Battle, LogEntry
from app.domain.records import battle_summaries, cleared
from app.main import create_app

T0 = datetime(2026, 10, 1, tzinfo=timezone.utc)


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        c.app_state = app.state
        yield c


def battle(bid, run_id, hour, *, scenario=3, turn=7, minutes=20, ended=True, quest=None):
    start = T0 + timedelta(hours=hour)
    return Battle(
        id=bid, run_id=run_id, started_at=start, ended_at=start + timedelta(minutes=minutes) if ended else None,
        scenario=scenario, quest=quest, turn=turn, map_name="Garreg Mach", divine_pulses=1,
    )


def test_every_runs_finished_battles_with_what_records_compare(client):
    first = client.post("/api/runs", json={"name": "Maddening BE"}).json()["id"]
    second = client.post("/api/runs", json={"name": "Hard GD"}).json()["id"]
    client.app_state.battles.add(battle("a1", first, 1, turn=6, minutes=14))
    client.app_state.battles.add(battle("a2", first, 2, ended=False))
    client.app_state.battles.add(battle("a3", first, 3, scenario=None))
    client.app_state.battles.add(battle("a4", first, 4, turn=None))
    client.app_state.battles.add(battle("b1", second, 5, turn=9, minutes=30, quest=102))
    records = client.get("/api/battles/records").json()
    assert sorted(r["battle_id"] for r in records) == ["a1", "b1"]
    a1 = next(r for r in records if r["battle_id"] == "a1")
    assert a1 == {
        "run_id": first, "run_name": "Maddening BE", "battle_id": "a1", "scenario": 3, "quest": None, "map_name": "Garreg Mach",
        "turn": 6, "seconds": 840.0, "started_at": a1["started_at"], "divine_pulses": 1, "route": a1["route"],
    }
    assert next(r for r in records if r["battle_id"] == "b1")["quest"] == 102


def test_no_runs_no_records(client):
    assert client.get("/api/battles/records").json() == []


@pytest.mark.parametrize(
    ("scenario", "start", "now", "defeated", "last", "expected"),
    [
        (82, 20, 0, 20, "phase", True),
        (0, 0, 0, 7, "defeat", True),  # the start wasn't read
        (3, 30, 25, 5, "defeat", True),  # a chapter won by defeating its commander
        (3, 20, 20, None, "phase", True),  # not read
        (82, 20, 20, 0, "phase", False),  # quit at once
        (82, 20, 16, 4, "defeat", False),
        (83, 20, 1, 19, "fell", False),
    ],
)
def test_a_battle_quit_restarted_or_lost_is_no_personal_best(scenario, start, now, defeated, last, expected):
    b = battle("x", "r", 1, scenario=scenario).model_copy(
        update={"enemies_start": start, "enemies_now": now, "enemies_defeated": defeated, "log": [LogEntry(t=1, turn=1, kind=last, text="")]}
    )
    assert cleared(b) is expected
    assert len(battle_summaries("r", "Run", [b])) == expected
