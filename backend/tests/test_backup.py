"""Settings > Storage > Back up everything and Restore from a backup (GET /api/backup, POST /api/backup/restore)."""
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.domain.battle import Battle
from app.domain.units import Death, Unit
from app.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        c.app_state = app.state
        yield c


def make_run(client, name, battles=0):
    run_id = client.post("/api/runs", json={"name": name}).json()["id"]
    for n in range(battles):
        client.app_state.battles.add(Battle(id=f"{run_id}-{n}", run_id=run_id,
                                            started_at=datetime(2026, 10, 14, n, tzinfo=timezone.utc)))
    return run_id


def names(client):
    return sorted(run["name"] for run in client.get("/api/runs").json()["runs"])


def test_a_backup_holds_every_run_with_its_battles_and_restores_beside_them(client):
    make_run(client, "Azure Moon", battles=2)
    make_run(client, "Verdant Wind", battles=1)
    backup = client.get("/api/backup").json()
    assert backup["format"] == "divine-pulse-backup" and backup["version"] == 1 and backup["skipped"] == []
    assert sorted((r["run"]["name"], len(r["battles"])) for r in backup["runs"]) == [("Azure Moon", 2), ("Verdant Wind", 1)]

    # Restored as new: each run comes in beside its namesake, with its battles.
    result = client.post("/api/backup/restore", json=backup).json()
    assert sorted(r["name"] for r in result["added"]) == ["Azure Moon (restored)", "Verdant Wind (restored)"]
    assert result["replaced"] == [] and result["skipped"] == []
    restored = next(r for r in result["added"] if r["name"] == "Azure Moon (restored)")
    assert len(client.get(f"/api/runs/{restored['id']}/battles").json()) == 2
    # Again: the names that are taken now move on to (restored 2).
    again = client.post("/api/backup/restore", json=backup).json()
    assert "Azure Moon (restored 2)" in [r["name"] for r in again["added"]]


def test_replace_takes_the_place_of_the_run_with_the_same_name(client):
    azure = make_run(client, "Azure Moon", battles=1)
    backup = client.get("/api/backup").json()
    client.app_state.battles.add(Battle(id="later", run_id=azure, started_at=datetime(2026, 11, 1, tzinfo=timezone.utc)))
    assert len(client.get(f"/api/runs/{azure}/battles").json()) == 2
    result = client.post("/api/backup/restore", params={"replace": True}, json=backup).json()
    assert result["replaced"] == [{"id": azure, "name": "Azure Moon"}] and result["added"] == []
    assert len(client.get(f"/api/runs/{azure}/battles").json()) == 1
    assert names(client) == ["Azure Moon"]


def test_a_damaged_run_in_the_backup_is_skipped_and_named(client):
    make_run(client, "Azure Moon", battles=1)
    backup = client.get("/api/backup").json()
    good = backup["runs"][0]
    broken = {**good, "run": {**good["run"], "name": "Crimson Flower", "units": "not units"}}
    stray = {**good, "battles": [{**good["battles"][0], "run_id": "someone-else"}], "run": {**good["run"], "name": "Silver Snow"}}
    result = client.post("/api/backup/restore", json={**backup, "runs": [broken, stray, "junk", good]}).json()
    assert [r["name"] for r in result["skipped"]] == ["Crimson Flower", "Silver Snow", "A run"]
    assert [r["name"] for r in result["added"]] == ["Azure Moon (restored)"]


@pytest.mark.parametrize("body", [
    {"format": "divine-pulse-run", "version": 1, "runs": []},
    {"format": "divine-pulse-backup", "version": 2, "runs": []},
    {"format": "divine-pulse-backup", "version": 1, "runs": "all of them"},
])
def test_an_unknown_backup_is_refused(client, body):
    assert client.post("/api/backup/restore", json=body).status_code == 422


def test_a_long_name_stays_within_the_limit_when_restored_beside_itself(client):
    long = "A" * 60
    make_run(client, long)
    result = client.post("/api/backup/restore", json=client.get("/api/backup").json()).json()
    added = result["added"][0]["name"]
    assert len(added) <= 60 and added.endswith(" (restored)")


def test_a_run_that_cannot_be_written_does_not_hide_the_others(client, monkeypatch):
    make_run(client, "Azure Moon")
    make_run(client, "Verdant Wind")
    backup = client.get("/api/backup").json()
    save = client.app_state.store.save

    def full(run):
        if run.name.startswith("Azure"):
            raise OSError("disk full")
        save(run)

    monkeypatch.setattr(client.app_state.store, "save", full)
    result = client.post("/api/backup/restore", json=backup).json()
    assert [r["name"] for r in result["skipped"]] == ["Azure Moon"]
    assert [r["name"] for r in result["added"]] == ["Verdant Wind (restored)"]


def test_a_restored_dead_unit_still_links_to_the_battle_where_it_fell(client):
    azure = make_run(client, "Azure Moon", battles=2)
    client.app_state.store.apply_units(azure, {"dedue": Unit(name="Dedue", death=Death(battle_id=f"{azure}-1", turn=3))})
    added = client.post("/api/backup/restore", json=client.get("/api/backup").json()).json()["added"][0]["id"]
    death = client.app_state.store.get(added).units["dedue"].death
    fell_in = next(b for b in client.app_state.battles.list(added) if b.id == death.battle_id)
    assert fell_in.started_at.hour == 1 and death.turn == 3
