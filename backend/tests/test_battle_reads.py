"""The battle store keeps the last history it read (infrastructure/persistence.py), and personal bests each run's
summaries (application/operations.py): the same answers as reading the files, and never an old one."""

import json
import os

import pytest
from fastapi.testclient import TestClient

from app import composition
from app.infrastructure import game_tables, json_files, persistence
from app.infrastructure.persistence import BattleStore
from app.main import create_app
from helpers.saved_data import a_battle


@pytest.fixture
def decoded(monkeypatch):
    """How many times a history was decoded."""
    calls = []
    real = persistence.decode_battles

    def decode(contents):
        calls.append(1)
        return real(contents)

    monkeypatch.setattr(persistence, "decode_battles", decode)
    monkeypatch.setattr(json_files, "_notify", lambda message: None)
    return calls


@pytest.fixture
def store(tmp_path):
    store = BattleStore(tmp_path)
    store.add(a_battle("azure", "b1"))
    store.add(a_battle("azure", "b2"))
    return store


def ids(battles):
    return [b.id for b in battles]


def test_a_history_is_read_once_while_its_file_stays_the_same(store, decoded):
    first = store.list("azure")
    assert ids(first) == ids(store.list("azure")) == ["b1", "b2"]
    assert len(decoded) == 1
    first.clear()  # a caller's own list: the kept one is untouched
    assert ids(store.list("azure")) == ["b1", "b2"]


def test_every_change_shows_in_the_next_read(store):
    def after(change):
        store.list("azure")  # kept before the change
        change()
        return store.list("azure")

    assert ids(after(lambda: store.add(a_battle("azure", "b3")))) == ["b1", "b2", "b3"]
    assert after(lambda: store.set_note("azure", "b1", "Lost Alder"))[0].note == "Lost Alder"
    assert ids(after(lambda: store.discard("azure", ["b1"]))) == ["b2", "b3"]
    assert ids(after(lambda: store.restore("azure", ["b1"]))) == ["b1", "b2", "b3"]
    assert ids(after(lambda: store.delete("azure", "b2"))) == ["b1", "b3"]
    assert ids(after(lambda: store.replace("azure", [a_battle("azure", "b9")]))) == ["b9"]
    assert after(lambda: store.delete_run("azure", "azure-1")) == []
    assert ids(after(lambda: store.restore_run("azure-1", "azure"))) == ["b9"]


def test_a_file_changed_by_something_else_is_read_again(store, tmp_path):
    store.list("azure")
    before = store.revision("azure")
    path = tmp_path / "azure.json"
    kept = json.loads(path.read_text(encoding="utf-8"))[:1]
    replacement = tmp_path / "synced.tmp"
    replacement.write_text(json.dumps(kept), encoding="utf-8")
    os.replace(replacement, path)
    assert store.revision("azure") != before
    assert ids(store.list("azure")) == ["b1"]


def test_only_the_last_run_read_is_kept(store, decoded):
    store.add(a_battle("silver", "s1"))
    decoded.clear()
    for run_id in ("azure", "azure", "silver", "azure"):
        store.list(run_id)
    assert len(decoded) == 3


def test_a_backup_standing_in_for_a_damaged_file_is_never_kept(store, tmp_path, decoded):
    path = tmp_path / "azure.json"
    good = path.read_bytes()
    path.write_text("[{broken", encoding="utf-8")
    assert ids(store.list("azure")) == ["b1"]  # the backup, from before the second battle
    assert store.revision("azure") is None
    path.write_bytes(good)
    assert ids(store.list("azure")) == ["b1", "b2"]
    assert store.revision("azure") is not None


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        c.app_state = app.state
        c.run = c.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
        for battle_id in ("b1", "b2"):
            app.state.battles.add(a_battle(c.run, battle_id, turn=5))
        yield c


def test_reading_every_page_leaves_the_kept_battles_as_saved(client, tmp_path):
    """The kept battles are shared: a page that changed one would show the change everywhere."""
    pages = ("battles", "battles/export", "battles/duplicates", "export")
    first = [client.get(f"/api/runs/{client.run}/{page}").json() for page in pages]
    client.get("/api/battles/records"), client.get("/api/backup"), client.get("/api/runs")
    assert [client.get(f"/api/runs/{client.run}/{page}").json() for page in pages] == first
    kept = client.app_state.battles.list(client.run)
    assert kept == BattleStore(client.app_state.battles.dir).list(client.run)


def test_personal_bests_read_only_the_runs_that_changed(client, decoded):
    other = client.post("/api/runs", json={"name": "Silver Snow"}).json()["id"]
    client.app_state.battles.add(a_battle(other, "s1", turn=9))

    def records():
        decoded.clear()
        return sorted((r["run_name"], r["battle_id"]) for r in client.get("/api/battles/records").json())

    everything = [("Azure Moon", "b1"), ("Azure Moon", "b2"), ("Silver Snow", "s1")]
    assert records() == everything
    assert records() == everything and not decoded
    client.app_state.battles.discard(client.run, ["b1"])
    assert records() == everything[1:]
    client.patch(f"/api/runs/{other}", json={"name": "Church"})
    assert records() == [("Azure Moon", "b2"), ("Church", "s1")]
    client.delete(f"/api/runs/{other}")
    assert records() == [("Azure Moon", "b2")]


def test_personal_bests_take_the_routes_of_a_new_import(client, monkeypatch):
    """A battle's route comes from the game files' names: importing them changes it with the history unchanged."""
    def routes():
        return {r["route"] for r in client.get("/api/battles/records").json()}

    monkeypatch.setattr(composition, "route_of", lambda run, battles: None)
    assert routes() == {None}
    monkeypatch.setattr(composition, "route_of", lambda run, battles: "vw")
    monkeypatch.setattr(game_tables, "_generation", lambda: ("a new import",))
    assert routes() == {"vw"}


def test_personal_bests_come_back_once_a_damaged_history_can_be_read(client):
    path = client.app_state.battles.dir / f"{client.run}.json"
    backup = path.with_suffix(".json.bak")
    good, spare = path.read_bytes(), backup.read_bytes()
    path.write_text("[{broken", encoding="utf-8")
    backup.write_text("[{broken", encoding="utf-8")
    assert client.get("/api/battles/records").json() == []
    path.write_bytes(good)
    backup.write_bytes(spare)
    assert len(client.get("/api/battles/records").json()) == 2
