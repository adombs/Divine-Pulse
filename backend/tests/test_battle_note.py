"""A note on a recorded battle (#535): the player's own line or two about the battle as a whole."""

from fastapi.testclient import TestClient

from app.domain.battle import MAX_NOTE, Battle, BattleBookmark
from app.infrastructure.persistence import BattleStore
from app.main import create_app


def _battle(run_id, battle_id="one", **extra):
    return Battle(id=battle_id, run_id=run_id, started_at="2026-01-01T00:00:00Z", map_name="Made-up Field", units=[], **extra)


def test_older_battles_load_with_no_note(tmp_path):
    store = BattleStore(tmp_path)
    store.add(_battle("vw"))
    assert store.list("vw")[0].note is None


def test_the_store_keeps_a_note_and_nothing_else_changes(tmp_path):
    store = BattleStore(tmp_path)
    store.add(_battle("vw", "one"))
    store.add(_battle("vw", "two", bookmarks=[BattleBookmark(key="r1", t=1)]))
    store.set_note("vw", "two", "Lost Leonie to the archer on the bridge")
    one, two = store.list("vw")
    assert one.note is None and two.note == "Lost Leonie to the archer on the bridge"
    assert [b.key for b in two.bookmarks] == ["r1"] and two.map_name == "Made-up Field"
    store.set_note("vw", "two", None)
    assert store.list("vw")[1].note is None


def test_a_note_through_the_api(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        run = client.post("/api/runs", json={"name": "Test Route"}).json()
        BattleStore(tmp_path / "battles").add(_battle(run["id"]))
        url = f"/api/runs/{run['id']}/battles/one/note"
        # Spaces tidied in each line, blank lines dropped.
        saved = client.put(url, json={"note": "  Lost Leonie   to the archer \n\n Deploy Hilda next time  "})
        assert saved.status_code == 200
        assert saved.json() == {"note": "Lost Leonie to the archer\nDeploy Hilda next time"}
        battles = client.get(f"/api/runs/{run['id']}/battles").json()
        battles = battles["battles"] if isinstance(battles, dict) else battles
        assert battles[0]["note"] == "Lost Leonie to the archer\nDeploy Hilda next time"
        # An empty note clears it.
        assert client.put(url, json={"note": "   "}).json() == {"note": None}
        assert client.put(f"/api/runs/{run['id']}/battles/nope/note", json={"note": "x"}).status_code == 404
        assert client.put("/api/runs/nope/battles/one/note", json={"note": "x"}).status_code == 404
        assert client.put(url, json={"note": "x" * (MAX_NOTE + 1)}).status_code == 422


def test_a_note_goes_with_the_battles_export_and_import(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        first = client.post("/api/runs", json={"name": "First"}).json()["id"]
        BattleStore(tmp_path / "battles").add(_battle(first))
        client.put(f"/api/runs/{first}/battles/one/note", json={"note": "Kept across runs"})
        exported = client.get(f"/api/runs/{first}/battles/export").json()
        second = client.post("/api/runs", json={"name": "Second"}).json()["id"]
        assert client.post(f"/api/runs/{second}/battles/import", json=exported).status_code == 200
        battles = client.get(f"/api/runs/{second}/battles").json()
        battles = battles["battles"] if isinstance(battles, dict) else battles
        assert [b["note"] for b in battles] == ["Kept across runs"]
