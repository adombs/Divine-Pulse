"""What each failure becomes on the API (interface/api.py): the status and the message the page shows. Operations fail
through stand-ins; nothing here reads the game or a real save folder."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.application import operations as ops
from app.application.operations import BackendOperations
from app.domain.battle import Battle
from app.interface import api
from app.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        yield c


def runtime(client):
    return client.app.state.runtime


def fail(error: Exception):
    def raise_it(*args, **kwargs):
        raise error

    return raise_it


def detail(response) -> str:
    return response.json()["detail"]


# Game files


@pytest.mark.parametrize(
    ("route", "body", "method"),
    [
        ("/api/game-assets/import", {"dump": "D:/dump"}, "start"),
        ("/api/game-assets/import-nsps", {"nsps": ["D:/base.nsp"], "keys": "D:/prod.keys"}, "start_nsps"),
    ],
)
def test_an_import_already_running_is_a_conflict_and_a_bad_dump_a_bad_request(client, monkeypatch, route, body, method):
    importer = runtime(client).game_import
    monkeypatch.setattr(importer, method, fail(RuntimeError("An import is already running.")))
    response = client.post(route, json=body)
    assert response.status_code == 409 and detail(response) == "An import is already running."

    monkeypatch.setattr(importer, method, fail(OSError("D:/dump is not a folder")))
    response = client.post(route, json=body)
    assert response.status_code == 400 and detail(response) == "D:/dump is not a folder"

    monkeypatch.setattr(importer, method, fail(ValueError("not a Three Houses dump")))
    response = client.post(route, json=body)
    assert response.status_code == 400 and detail(response) == "not a Three Houses dump"


def test_picking_keys_needs_the_desktop_window(client):
    response = client.post("/api/game-assets/pick-keys")
    assert response.status_code == 501 and detail(response) == "No desktop window is available."
    client.app.state.pick_game_keys = lambda: "D:/keys/prod.keys"
    assert client.post("/api/game-assets/pick-keys").json() == {"path": "D:/keys/prod.keys"}


@pytest.mark.parametrize("error", [OSError("manifest.json is gone"), ValueError("bad manifest"), KeyError("files"),
                                   TypeError("not a dict")])
def test_a_check_that_cannot_run_reports_a_failed_check(client, monkeypatch, error):
    monkeypatch.setattr(runtime(client).game_import, "verify", fail(error))
    assert client.post("/api/game-assets/verify").json() == {"ok": False, "checked": 0, "errors": [str(error)],
                                                            "warnings": []}


def test_deleting_game_files_during_an_import_is_a_conflict(client, monkeypatch):
    monkeypatch.setattr(runtime(client).game_import, "delete", fail(RuntimeError("An import is running.")))
    response = client.delete("/api/game-assets")
    assert response.status_code == 409 and detail(response) == "An import is running."


# Desktop window


def test_showing_the_window_without_one_is_not_found(client):
    response = client.post("/api/window/show")
    assert response.status_code == 404 and detail(response) == "No desktop window is available."


def test_showing_a_window_that_is_gone_is_not_found(client):
    client.app.state.show_window = fail(LookupError("The window was closed."))
    response = client.post("/api/window/show")
    assert response.status_code == 404 and detail(response) == "The window was closed."


def test_showing_the_window_calls_it(client):
    shown = []
    client.app.state.show_window = lambda: shown.append(True)
    assert client.post("/api/window/show").status_code == 200
    assert shown == [True]


# Run files


def exported_run(client) -> dict:
    run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
    client.app.state.battles.add(Battle(id="b1", run_id=run_id, started_at=datetime(2026, 10, 14, tzinfo=timezone.utc)))
    return client.get(f"/api/runs/{run_id}/export").json()


def test_a_run_file_with_another_runs_battle_is_refused(client):
    exported = exported_run(client)
    exported["battles"][0]["run_id"] = "someone-else"
    response = client.post("/api/runs/import", params={"name": "Copy"}, json=exported)
    assert response.status_code == 422
    assert detail(response) == "Invalid run file: A battle belongs to a different run."


@pytest.mark.parametrize(
    "change",
    [
        lambda f: f.update(run={"name": "no id"}),  # a run that doesn't validate
        lambda f: f.update(battles=[{"id": 3}]),  # a battle that doesn't validate
        lambda f: f.update(battles=None),  # battles that aren't a list
    ],
)
def test_a_run_file_that_does_not_validate_is_refused(client, change):
    exported = exported_run(client)
    change(exported)
    response = client.post("/api/runs/import", params={"name": "Copy"}, json=exported)
    assert response.status_code == 422 and detail(response).startswith("Invalid run file:")


def test_a_run_file_with_an_empty_name_is_refused(client):
    exported = exported_run(client)
    response = client.post("/api/runs/import", params={"name": "   "}, json=exported)
    assert response.status_code == 422 and detail(response).startswith("Invalid run file:")


# Problem report: the game files' line


@pytest.mark.parametrize(
    ("status", "line"),
    [
        ({"available": False}, "not imported"),
        ({"available": False, "error": "manifest.json is damaged"}, "not imported (manifest.json is damaged)"),
        ({"available": True, "version": "1.2.0"}, "imported, game 1.2.0"),
        ({"available": True}, "imported, game version unknown"),
        ({"available": True, "version": "1.2.0", "outdated": True}, "imported, game 1.2.0, needs re-importing"),
    ],
)
def test_the_problem_report_names_the_game_files_state(client, monkeypatch, status, line):
    monkeypatch.setattr(runtime(client).game_import, "status", lambda: status)
    monkeypatch.setattr(BackendOperations, "problem_report", lambda self, game_files: f"Game files: {game_files}")
    assert client.get("/api/report").json() == {"text": f"Game files: {line}"}


# Folders and save snapshots


@pytest.mark.parametrize(
    ("route", "operation"),
    [("/api/about/open-data-folder", "open_data_folder"), ("/api/save-backups/open", "open_save_backups")],
)
def test_a_folder_that_cannot_be_opened_is_a_server_error_with_the_reason(client, monkeypatch, route, operation):
    monkeypatch.setattr(BackendOperations, operation, fail(OSError("No program opens folders")))
    response = client.post(route)
    assert response.status_code == 500 and detail(response) == "No program opens folders"


@pytest.mark.parametrize(
    ("route", "operation"),
    [
        ("/api/save-backups/snapshots", "take_save_snapshot"),
        ("/api/save-backups/restore", "restore_save_snapshot"),
        ("/api/save-backups/delete", "delete_save_snapshot"),
        ("/api/save-backups/undelete", "undelete_save_snapshot"),
    ],
)
def test_snapshot_routes_say_why_they_could_not_run(client, monkeypatch, route, operation):
    body = {"save": "eden-1", "snapshot": "2026-12-01"}
    monkeypatch.setattr(BackendOperations, operation, fail(RuntimeError("Close the game first.")))
    response = client.post(route, json=body)
    assert response.status_code == 409 and detail(response) == "Close the game first."

    monkeypatch.setattr(BackendOperations, operation, fail(OSError("The drive is gone")))
    response = client.post(route, json=body)
    assert response.status_code == 500 and detail(response) == "Couldn't reach the files: The drive is gone"


# Operation errors


@pytest.mark.parametrize(
    ("error", "status", "message"),
    [
        (ops.RunNameTaken("Azure Moon"), 409, 'There is already a run called "Azure Moon".'),
        (ops.DuplicateInvalid("Keep one battle of each group."), 400, "Keep one battle of each group."),
        (ops.RunInBattle("A battle is being recorded."), 400, "A battle is being recorded."),
        (ops.RunMissing("x"), 404, "Run not found."),
        (ops.UnitMissing("x"), 404, "Unit not found."),
        (ops.BattleMissing("x"), 404, "Battle not found."),
    ],
)
def test_each_operation_error_has_its_reply(error, status, message):
    with pytest.raises(HTTPException) as raised:
        api._raise_http(error)
    assert raised.value.status_code == status and raised.value.detail == message
    assert raised.value.__cause__ is error


def test_an_operation_error_without_a_reply_is_raised_as_it_is():
    class Unmapped(ops.OperationError):
        pass

    error = Unmapped("new kind of failure")
    with pytest.raises(Unmapped) as raised:
        api._raise_http(error)
    assert raised.value is error


def test_a_missing_unit_is_not_found_on_its_routes(client):
    run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
    response = client.put(f"/api/runs/{run_id}/units/nobody/plan", json={})
    assert response.status_code == 404 and detail(response) == "Unit not found."
