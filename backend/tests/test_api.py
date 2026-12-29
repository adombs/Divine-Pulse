
import pytest
from fastapi.testclient import TestClient

from app import __version__
from app.main import create_app

STATS = dict(hp=30, mv=4, str=10, mag=5, dex=8, spd=9, lck=6, **{"def": 7}, res=3, cha=4)


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        c.app_state = app.state
        yield c


def make_run(client, name="Golden Wildfire"):
    r = client.post("/api/runs", json={"name": name})
    assert r.status_code == 200
    return r.json()["id"]


def test_run_lifecycle(client):
    run_id = make_run(client)
    assert run_id == "golden-wildfire"
    runs = client.get("/api/runs").json()
    assert runs["active_run_id"] == run_id  # first run becomes active
    assert client.post("/api/runs", json={"name": " golden  WILDFIRE "}).status_code == 409  # same name
    second = make_run(client, "Golden Wildfire+")
    assert second == "golden-wildfire-2"
    client.patch(f"/api/runs/{second}", json={"name": "Azure Moon"})
    client.post(f"/api/runs/{second}/activate")
    assert client.get("/api/runs").json()["active_run_id"] == second
    client.delete(f"/api/runs/{second}")
    runs = client.get("/api/runs").json()
    assert [r["id"] for r in runs["runs"]] == [run_id]
    assert runs["active_run_id"] == run_id


def test_run_names_are_validated(client):
    assert client.post("/api/runs", json={"name": "  "}).status_code == 422
    assert client.post("/api/runs", json={"name": "x" * 61}).status_code == 422
    run_id = make_run(client, "Azure Moon")
    other = make_run(client, "Silver Snow")
    r = client.patch(f"/api/runs/{other}", json={"name": "azure moon"})
    assert r.status_code == 409 and "Azure Moon" in r.json()["detail"]
    assert client.patch(f"/api/runs/{run_id}", json={"name": "Azure  Moon"}).status_code == 200  # its own name
    assert client.get("/api/runs/../settings/units").status_code == 404


def test_run_and_battle_export_import_round_trip(client):
    from datetime import datetime, timezone
    from app.domain.battle import Battle

    source_id = make_run(client, "Azure Moon")
    client.app_state.battles.add(Battle(id="battle-one", run_id=source_id, started_at=datetime(2026, 10, 14, tzinfo=timezone.utc)))
    exported = client.get(f"/api/runs/{source_id}/export").json()
    assert exported["format"] == "divine-pulse-run" and exported["version"] == 1
    assert len(exported["battles"]) == 1
    assert client.post("/api/runs/import", json=exported).status_code == 409
    imported = client.post("/api/runs/import", params={"name": "Azure Moon Copy"}, json=exported)
    assert imported.status_code == 200
    new_id = imported.json()["id"]
    assert new_id != source_id and imported.json()["name"] == "Azure Moon Copy"
    assert client.get(f"/api/runs/{new_id}/battles").json()[0]["id"] != "battle-one"
    # Files with the former format name migrate on import.
    assert client.post("/api/runs/import", params={"name": "Legacy copy"},
                       json={**exported, "format": "fe3h-tracker-run"}).status_code == 200

    battle_file = client.get(f"/api/runs/{source_id}/battles/export").json()
    assert battle_file["format"] == "divine-pulse-battles"
    assert client.post(f"/api/runs/{new_id}/battles/import", json=battle_file).json()["added"] == 1
    added = client.post(f"/api/runs/{source_id}/battles/import", json=battle_file).json()
    assert added["added"] == 1 and len(added["ids"]) == 1
    copied = client.get(f"/api/runs/{source_id}/battles").json()
    assert len({battle["id"] for battle in copied}) == 2
    assert added["ids"][0] in {battle["id"] for battle in copied} and added["ids"][0] != "battle-one"
    # Undo takes out exactly the imported battles, and is harmless when repeated.
    assert client.post(f"/api/runs/{source_id}/battles/discard", json={"ids": added["ids"]}).json() == {"removed": 1}
    assert [battle["id"] for battle in client.get(f"/api/runs/{source_id}/battles").json()] == ["battle-one"]
    assert client.post(f"/api/runs/{source_id}/battles/discard", json={"ids": added["ids"]}).json() == {"removed": 0}
    assert client.post("/api/runs/missing/battles/discard", json={"ids": added["ids"]}).status_code == 404
    client.post(f"/api/runs/{source_id}/battles/import", json=battle_file)
    replaced = client.post("/api/runs/import?overwrite=true", json=exported)
    assert replaced.status_code == 200 and replaced.json()["id"] == source_id
    assert len(client.get(f"/api/runs/{source_id}/battles").json()) == 1



def test_run_and_battle_import_reject_invalid_files(client):
    assert client.post("/api/runs/import", json={"format": "bad", "version": 1}).status_code == 422
    run_id = make_run(client)
    assert client.post(f"/api/runs/{run_id}/battles/import", json={"format": "fe3h-tracker-battles", "version": 1, "battles": [{"bad": True}]}).status_code == 422


def test_battalion_identity_and_battle_assignment_survive_public_updates_and_exports(client):
    from datetime import datetime, timezone
    from app.domain.battle import Battle, BattleUnitStats
    from app.domain.units import Unit

    run_id = make_run(client, "Assignment test")
    client.app_state.store.put_unit(run_id, "aster", Unit(name="Aster", battalion="Current company", battalion_id=0,
                                                          battalion_exp=230, battalion_endurance=12))
    response = client.put(f"/api/runs/{run_id}/units/aster/ebst", json={"offense": "magical"})
    assert response.status_code == 200
    assert response.json()["battalion_id"] == 0
    recorded = BattleUnitStats(key="aster", name="Aster", start_level=10, level=10, start=STATS, now=STATS,
                               battalion="Earlier company", battalion_id=3, battalion_exp=115,
                               battalion_endurance=51, gambit_uses=0)
    # A pre-feature recording has no assignment; absence must remain unknown after migration.
    older = BattleUnitStats(key="bram", name="Bram", start_level=10, level=10, start=STATS, now=STATS)
    client.app_state.battles.add(Battle(id="assignment-battle", run_id=run_id,
                                     started_at=datetime(2026, 10, 14, tzinfo=timezone.utc), units=[recorded, older]))
    exported = client.get(f"/api/runs/{run_id}/export").json()
    imported = client.post("/api/runs/import", params={"name": "Assignment copy"}, json=exported)
    assert imported.status_code == 200
    new_id = imported.json()["id"]
    [unit] = client.get(f"/api/runs/{new_id}/units").json()
    assert (unit["battalion"], unit["battalion_id"]) == ("Current company", 0)
    assert (unit["battalion_exp"], unit["battalion_endurance"], unit["gambit_uses"]) == (230, 12, None)
    [battle] = client.get(f"/api/runs/{new_id}/battles").json()
    historical, unknown = battle["units"]
    assert (historical["battalion"], historical["battalion_id"]) == ("Earlier company", 3)
    # The battle keeps its own runtime state, not the roster's.
    assert (historical["battalion_exp"], historical["battalion_endurance"], historical["gambit_uses"]) == (115, 51, 0)
    assert unknown["battalion"] is None and unknown["battalion_id"] is None
    assert (unknown["battalion_exp"], unknown["battalion_endurance"], unknown["gambit_uses"]) == (None, None, None)


def test_units_are_not_editable_and_scan_history_is_unavailable(client):
    run_id = make_run(client)
    path = f"/api/runs/{run_id}/units/aster"
    assert client.delete(path).status_code in {404, 405}
    assert client.put(path + "/portrait", json={"gender": "female"}).status_code in {404, 405}
    assert client.post("/api/scan/undo").status_code in {404, 405}
    assert client.get("/api/scans").status_code == 404


def test_recording_limit_is_validated(client):
    assert client.get("/api/settings").json()["max_recordings"] == 3
    for limit in (0, 1000):
        response = client.put("/api/settings", json={"max_recordings": limit})
        assert response.status_code == 200 and response.json()["max_recordings"] == limit
    for invalid in (-1, 1001, 1.5):
        assert client.put("/api/settings", json={"max_recordings": invalid}).status_code == 422
    assert client.put("/api/settings", json={"auto_interval_s": 0.05}).status_code == 422


def test_memory_check_requires_the_emulator(client, monkeypatch):
    from app.domain.settings import DEFAULT_MEMORY_READER
    from app.gamemem import fe3h
    from app.gamemem.emulators import names
    from app.gamemem.readers import emulators_for

    monkeypatch.setattr(fe3h, "running", lambda emulators: [])
    assert DEFAULT_MEMORY_READER == "auto"
    message = client.get("/api/memory/check").json()["message"]
    if len(emulators_for("auto")) > 1:
        assert message.startswith("No supported program is running.")
        assert all(e.name in message for e in emulators_for("auto"))
    else:  # macOS: only Ryujinx's family runs there
        assert message == f"{names(emulators_for('auto'))} isn't running."
    client.put("/api/settings", json={"memory_reader": "eden"})
    assert client.get("/api/memory/check").json() == {"ok": False, "message": f"{names(emulators_for('eden'))} isn't running."}


def test_battle_endpoints(client):
    from datetime import datetime, timezone

    from app.battle import Battle, BattleUnitStats

    run_id = make_run(client)
    assert client.get("/api/battle").json() == {"battle": None}
    stats = dict(STATS)
    unit = BattleUnitStats(key="felix", name="Felix", start_level=10, level=11, start=stats, now={**stats, "str": 11})
    client.app_state.battles.add(Battle(id="b1", run_id=run_id, started_at=datetime(2026, 10, 14, tzinfo=timezone.utc), ended_at=datetime(2026, 10, 14, 0, 10, tzinfo=timezone.utc), units=[unit]))
    [b] = client.get(f"/api/runs/{run_id}/battles").json()
    assert (b["id"], b["seconds"], b["level_ups"], b["stat_points"], b["active"]) == ("b1", 600, 1, 1, False)
    assert b["units"][0]["gains"] == {"str": 1}
    assert client.delete(f"/api/runs/{run_id}/battles/b1").status_code == 200
    assert client.get(f"/api/runs/{run_id}/battles").json() == []
    assert [d.id for d in client.app_state.battles.discarded(run_id)] == ["b1"]  # set aside, so it can be undone
    assert client.delete(f"/api/runs/{run_id}/battles/b1").status_code == 404
    assert client.post(f"/api/runs/{run_id}/battles/restore", json={"ids": ["b1"]}).status_code == 200
    assert [b["id"] for b in client.get(f"/api/runs/{run_id}/battles").json()] == ["b1"]
    assert client.app_state.battles.discarded(run_id) == []


def test_deleting_a_run_deletes_its_battles(client):
    from datetime import datetime, timezone

    from app.battle import Battle

    run_id = make_run(client)
    client.app_state.battles.add(Battle(id="b1", run_id=run_id, started_at=datetime(2026, 10, 14, tzinfo=timezone.utc)))
    assert client.delete(f"/api/runs/{run_id}").status_code == 200
    assert make_run(client) == run_id  # same name, same ID
    assert client.get(f"/api/runs/{run_id}/battles").json() == []


def test_undo_a_run_delete_with_the_entry_it_returns(client):
    """The Runs page's Undo restores the deleted run, battles included, from the entry the delete answered with."""
    from datetime import datetime, timezone

    from app.battle import Battle

    run_id = make_run(client, "Undo me")
    client.app_state.battles.add(Battle(id="b1", run_id=run_id, started_at=datetime(2026, 10, 14, tzinfo=timezone.utc)))
    deleted = client.delete(f"/api/runs/{run_id}")
    assert deleted.status_code == 200
    entry = deleted.json()["entry"]
    assert [r["entry"] for r in client.get("/api/runs/deleted").json()] == [entry]
    restored = client.post(f"/api/runs/deleted/{entry}/restore")
    assert restored.status_code == 200
    assert restored.json()["id"] == run_id
    assert [b["id"] for b in client.get(f"/api/runs/{run_id}/battles").json()] == ["b1"]
    assert client.get("/api/runs/deleted").json() == []


def test_the_app_shares_the_launchers_settings(tmp_path):
    from app.config import SettingsStore
    from app.main import create_app

    store = SettingsStore(tmp_path / "settings.json")
    app = create_app(tmp_path, background=False, settings=store)
    assert app.state.settings is store
    app.state.settings.update(max_recordings=8)
    store.update(window={"x": 1, "y": 2, "width": 900, "height": 700, "maximized": False})  # the window saving its position on quit
    assert SettingsStore(tmp_path / "settings.json").get().max_recordings == 8


def test_window_mode_is_saved_and_applied_to_the_desktop_window(client):
    assert client.get("/api/settings").json()["window_mode"] == "windowed"
    # The API can be tested without attaching a desktop window.
    assert client.get("/api/about").json()["desktop"] is False
    assert client.put("/api/settings", json={"window_mode": "fullscreen"}).json()["window_mode"] == "fullscreen"
    assert client.put("/api/settings", json={"window_mode": "exclusive"}).status_code == 422

    modes = []
    client.app_state.show_window = lambda: None
    client.app_state.set_window_mode = modes.append
    assert client.get("/api/about").json()["desktop"] is True
    client.put("/api/settings", json={"window_mode": "windowed"})
    client.put("/api/settings", json={"window_mode": "fullscreen"})
    assert modes == ["windowed", "fullscreen"]


def test_about_says_where_the_data_lives(client, tmp_path):
    about = client.get("/api/about").json()
    from app.system.platform import current

    platform = current().ID
    assert about == {"version": __version__, "data_dir": str(tmp_path), "desktop": False, "platform": platform}


def test_run_ruleset_round_trip(client):
    run_id = make_run(client)
    assert client.get(f"/api/runs/{run_id}/ruleset").json() == {"rules": []}
    rules = [
        {"name": "  No   Divine Pulse ", "description": "Mistakes stand."},
        {"name": "Maddening"},
        {"name": "My own rule", "description": "", "check": "low-man"},
    ]
    saved = client.put(f"/api/runs/{run_id}/ruleset", json={"rules": rules})
    assert saved.status_code == 200
    expected = [
        {"name": "No Divine Pulse", "description": "Mistakes stand.", "check": None},
        {"name": "Maddening", "description": "", "check": None},
        {"name": "My own rule", "description": "", "check": "low-man"},
    ]
    assert saved.json() == {"rules": expected}
    assert client.get(f"/api/runs/{run_id}/ruleset").json() == {"rules": expected}
    # Reordering and removing is a full replacement, kept on disk with the run.
    client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [expected[2], expected[0]]})
    assert [r["name"] for r in client.get(f"/api/runs/{run_id}/ruleset").json()["rules"]] == ["My own rule", "No Divine Pulse"]
    exported = client.get(f"/api/runs/{run_id}/export").json()
    assert [r["name"] for r in exported["run"]["ruleset"]] == ["My own rule", "No Divine Pulse"]
    assert exported["run"]["ruleset"][0]["check"] == "low-man"


def test_run_ruleset_is_validated(client):
    run_id = make_run(client)
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": "   "}]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": "x" * 61}]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": "A", "extra": 1}]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": "A", "check": "made-up"}]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": "A", "check": "none"}]}).status_code == 200
    assert client.put(f"/api/runs/{run_id}/ruleset", json={"rules": [{"name": f"R{i}"} for i in range(41)]}).status_code == 422
    assert client.put("/api/runs/missing/ruleset", json={"rules": []}).status_code == 404
    assert client.get("/api/runs/missing/ruleset").status_code == 404


def test_runs_saved_before_rulesets_load_with_none(tmp_path):
    from app.infrastructure.persistence import RunStore

    store = RunStore(tmp_path)
    (tmp_path / "old.json").write_text('{"schema_version": 1, "id": "old", "name": "Old"}', encoding="utf-8")
    assert store.get("old").ruleset == []
    # Rules saved before checks had ids have none, and are checked by their name.
    (tmp_path / "older.json").write_text(
        '{"schema_version": 1, "id": "older", "name": "Older", "ruleset": [{"name": "Low man", "description": ""}]}', encoding="utf-8"
    )
    assert store.get("older").ruleset[0].check is None


def test_frontend_files_served_through_a_symlinked_folder(tmp_path, monkeypatch):
    """The macOS app reaches its frontend through Frameworks/frontend_dist -> ../Resources/frontend_dist."""
    import app.main as main

    real = tmp_path / "Resources" / "frontend_dist"
    (real / "assets").mkdir(parents=True)
    (real / "brand").mkdir()
    (real / "index.html").write_text("<html>page</html>")
    (real / "brand" / "logo.png").write_bytes(b"PNGDATA")
    (tmp_path / "Frameworks").mkdir()
    linked = tmp_path / "Frameworks" / "frontend_dist"
    try:
        linked.symlink_to(real, target_is_directory=True)
    except OSError as error:  # Windows allows symlinks only to administrators or with Developer Mode on
        pytest.skip(f"can't create a symlink here: {error}")
    monkeypatch.setattr(main, "FRONTEND_DIST", linked)
    data = tmp_path / "data"
    data.mkdir()

    with TestClient(main.create_app(data, background=False)) as c:
        assert c.get("/brand/logo.png").content == b"PNGDATA"
        assert "page" in c.get("/settings").text


def test_files_not_named_as_runs_are_skipped(tmp_path):
    """A data folder on an exFAT drive or a network share gets a "._<name>" twin beside each file macOS writes, and
    Finder's Duplicate names a copy "<name> copy.json": neither stops the runs from loading."""
    from app.infrastructure.persistence import RunStore

    store = RunStore(tmp_path)
    run = store.create("Mine")
    (tmp_path / f"._{run.id}.json").write_bytes(b"\0\5\x16\7")
    (tmp_path / f"{run.id} copy.json").write_bytes((tmp_path / f"{run.id}.json").read_bytes())  # Finder's Duplicate
    assert [r.id for r in store.list()] == [run.id]
    assert [r.id for r in store.save_lineages()] == [run.id]


def test_erase_a_deleted_run(client):
    run_id = make_run(client)
    assert client.delete(f"/api/runs/{run_id}").status_code == 200
    [entry] = [r["entry"] for r in client.get("/api/runs/deleted").json()]
    assert client.delete(f"/api/runs/deleted/{entry}").status_code == 200
    assert client.get("/api/runs/deleted").json() == []
    assert client.delete(f"/api/runs/deleted/{entry}").status_code == 404
    assert client.post(f"/api/runs/deleted/{entry}/restore").status_code == 404


def test_apply_ebst_to_all_units_can_be_undone(client):
    from app.domain.units import Unit

    run_id = make_run(client, "eBST undo")
    aster = Unit(name="Aster", ebst_offense="magical", ebst_stats=["dex"])
    client.app_state.store.put_unit(run_id, "aster", aster)
    client.app_state.store.put_unit(run_id, "aster", aster)  # a new unit takes the default; now its own
    applied = client.put(f"/api/runs/{run_id}/ebst", json={"offense": "flex", "multipliers": {"hp": 2}})
    assert applied.status_code == 200
    body = applied.json()
    assert body["config"]["offense"] == "flex"
    assert body["previous"]["units"]["aster"] == {"offense": "magical", "defense": "auto", "stats": ["dex"], "multipliers": {}}

    restored = client.put(f"/api/runs/{run_id}/ebst/restore", json=body["previous"])
    assert restored.status_code == 200
    assert restored.json() == body["previous"]["default"]
    units = {unit["key"]: unit for unit in client.get(f"/api/runs/{run_id}/units").json()}
    assert units["aster"]["ebst_effective"] == body["previous"]["units"]["aster"]
    bad = {**body["previous"], "units": {"aster": {"offense": "sideways"}}}
    assert client.put(f"/api/runs/{run_id}/ebst/restore", json=bad).status_code == 422
    assert client.put("/api/runs/missing/ebst/restore", json=body["previous"]).status_code == 404
