"""Bookmarked moments of a recorded battle (#342)."""

from fastapi.testclient import TestClient

from app.domain.battle import MAX_BOOKMARKS, Battle, BattleBookmark
from app.infrastructure.persistence import BattleStore
from app.main import create_app


def _battle(run_id, battle_id="one"):
    return Battle(id=battle_id, run_id=run_id, started_at="2026-01-01T00:00:00Z", map_name="Made-up Field", units=[])


def test_older_battles_load_with_no_bookmarks(tmp_path):
    store = BattleStore(tmp_path)
    store.add(_battle("vw"))
    assert store.list("vw")[0].bookmarks == []


def test_the_store_keeps_a_battles_bookmarks_and_nothing_else_changes(tmp_path):
    store = BattleStore(tmp_path)
    store.add(_battle("vw", "one"))
    store.add(_battle("vw", "two"))
    store.set_bookmarks("vw", "two", [BattleBookmark(key="r12", t=30.5, label="The crit")])
    one, two = store.list("vw")
    assert one.bookmarks == [] and [(b.key, b.t, b.label) for b in two.bookmarks] == [("r12", 30.5, "The crit")]
    assert two.map_name == "Made-up Field"


def test_bookmarks_through_the_api(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        run = client.post("/api/runs", json={"name": "Test Route"}).json()
        BattleStore(tmp_path / "battles").add(_battle(run["id"]))
        url = f"/api/runs/{run['id']}/battles/one/bookmarks"
        body = client.put(url, json={"bookmarks": [
            {"key": "r40", "t": 90, "label": "  Byleth's   last stand "},
            {"key": "r12", "t": 30, "label": ""},
            {"key": "r40", "t": 90, "label": "Renamed"},
        ]})
        assert body.status_code == 200
        # One per row, the last one given; in time order; labels tidied.
        assert body.json()["bookmarks"] == [{"key": "r12", "t": 30.0, "label": ""}, {"key": "r40", "t": 90.0, "label": "Renamed"}]
        saved = client.get(f"/api/runs/{run['id']}/battles").json()
        battles = saved["battles"] if isinstance(saved, dict) else saved
        assert [b["key"] for b in battles[0]["bookmarks"]] == ["r12", "r40"]

        assert client.put(url, json={"bookmarks": []}).json() == {"bookmarks": []}
        assert client.put(f"/api/runs/{run['id']}/battles/nope/bookmarks", json={"bookmarks": []}).status_code == 404
        assert client.put("/api/runs/nope/battles/one/bookmarks", json={"bookmarks": []}).status_code == 404
        too_long = client.put(url, json={"bookmarks": [{"key": "r1", "t": 1, "label": "x" * 81}]})
        assert too_long.status_code == 422


def test_at_most_the_first_hundred_bookmarks_are_kept(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        run = client.post("/api/runs", json={"name": "Test Route"}).json()
        BattleStore(tmp_path / "battles").add(_battle(run["id"]))
        many = [{"key": f"r{i}", "t": i} for i in range(MAX_BOOKMARKS + 20)]
        kept = client.put(f"/api/runs/{run['id']}/battles/one/bookmarks", json={"bookmarks": many}).json()["bookmarks"]
        assert len(kept) == MAX_BOOKMARKS and kept[0]["key"] == "r0"
