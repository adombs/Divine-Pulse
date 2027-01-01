from __future__ import annotations

import asyncio
import json
import os
import re
from collections.abc import Callable
from typing import NoReturn

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import StreamingResponse

from .. import __version__
from ..application.operations import (
    BattleMissing,
    DuplicateInvalid,
    OperationError,
    RunInBattle,
    RunMissing,
    RunNameTaken,
    UnitMissing,
)
from .builds_api import restore_builds
from .companion_api import TOKEN_HEADER, phone_event, phone_game_assets
from .inputs import (
    BookmarksIn,
    DuplicatesResolveIn,
    EbstIn,
    EbstRestoreIn,
    GameDumpIn,
    GameNspsIn,
    MarksIn,
    NewRun,
    NoteIn,
    PlanIn,
    RestoreIn,
    RulesetIn,
    RunName,
    RunTagsIn,
    SaveSnapshotIn,
    SettingsIn,
)
from ..domain.ebst import EbstBackup, EbstConfig
from ..domain.runs import DeletedRun, RunSummary
from ..domain.runs import Rule, Run
from ..domain.storage import StorageReport
from ..domain.records import BattleSummary
from ..domain.units import UnitPlan
from ..domain.battle import Battle
from pydantic import ValidationError
from .responses import EbstAppliedOut, UnitOut
from .responses import DeletedRunOut, PlansOut, RulesetOut, RunsOut, battle_out
from .runtime import RuntimeView, runtime_for

router = APIRouter(prefix="/api")
# A Characters page key ("leonie", "byleth"): what an off-roster plan is kept under.
PLAN_KEY = re.compile(r"[a-z0-9_-]{1,40}")


# What a paired phone doesn't get of the settings: folders, the window, anything of the PC.
PC_ONLY_SETTINGS = ("save_folder", "window", "installation_version", "port")


@router.get("/game-assets/status")
def game_assets_status(request: Request) -> dict:
    status = _state(request).game_import.status()
    if request.scope.get("companion"):
        return phone_game_assets(status)
    return status


@router.post("/game-assets/scan")
def game_assets_scan(body: GameDumpIn, request: Request) -> dict:
    try:
        return _state(request).game_import.scan(body.dump)
    except (OSError, ValueError) as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/game-assets/import", status_code=202)
def game_assets_import(body: GameDumpIn, request: Request) -> dict:
    try:
        return {"job": _state(request).game_import.start(body.dump)}
    except RuntimeError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/game-assets/import-nsps", status_code=202)
def game_assets_import_nsps(body: GameNspsIn, request: Request) -> dict:
    try:
        return {"job": _state(request).game_import.start_nsps(body.nsps, body.keys, body.keep_dumps)}
    except RuntimeError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/game-assets/suggestions")
def game_assets_suggestions(request: Request) -> dict:
    """prod.keys and NSP files found in the emulators' folders: paths only, never the keys themselves."""
    return _state(request).game_import.suggestions()


@router.post("/game-assets/pick-nsps")
def game_assets_pick_nsps(request: Request) -> dict:
    pick = getattr(request.app.state, "pick_game_nsps", None)
    if pick is None:
        raise HTTPException(501, "No desktop window is available.")
    return {"paths": pick()}


@router.post("/game-assets/pick-keys")
def game_assets_pick_keys(request: Request) -> dict:
    pick = getattr(request.app.state, "pick_game_keys", None)
    if pick is None:
        raise HTTPException(501, "No desktop window is available.")
    return {"path": pick()}


@router.post("/game-assets/verify")
def game_assets_verify(request: Request) -> dict:
    try:
        return _state(request).game_import.verify()
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return {"ok": False, "checked": 0, "errors": [str(exc)], "warnings": []}


@router.post("/game-assets/pick-folder")
def game_assets_pick_folder(request: Request) -> dict:
    pick = getattr(request.app.state, "pick_game_dump", None)
    if pick is None:
        raise HTTPException(501, "No desktop window is available.")
    return {"path": pick()}


@router.delete("/game-assets")
def game_assets_delete(request: Request) -> None:
    try:
        _state(request).game_import.delete()
    except RuntimeError as exc:
        raise HTTPException(409, str(exc)) from exc


def _state(request: Request) -> RuntimeView:
    return runtime_for(request)


def _raise_http(exc: OperationError) -> NoReturn:
    if isinstance(exc, RunNameTaken):
        raise HTTPException(409, str(exc)) from exc
    if isinstance(exc, DuplicateInvalid):
        raise HTTPException(400, str(exc)) from exc
    if isinstance(exc, RunInBattle):
        raise HTTPException(400, str(exc)) from exc
    if isinstance(exc, RunMissing):
        raise HTTPException(404, "Run not found.") from exc
    if isinstance(exc, UnitMissing):
        raise HTTPException(404, "Unit not found.") from exc
    if isinstance(exc, BattleMissing):
        raise HTTPException(404, "Battle not found.") from exc
    raise exc


def _call[**P, R](operation: Callable[P, R], *args: P.args, **kwargs: P.kwargs) -> R:
    try:
        return operation(*args, **kwargs)
    except OperationError as exc:
        _raise_http(exc)


@router.get("/runs")
def list_runs(request: Request) -> RunsOut:
    runs, active_id = _state(request).operations.list_runs()
    return RunsOut(runs=runs, active_run_id=active_id)


@router.post("/runs")
def create_run(body: NewRun, request: Request) -> RunSummary:
    return _call(_state(request).operations.create_run, body.name, body.copy_from)


@router.get("/runs/deleted")
def list_deleted_runs(request: Request) -> list[DeletedRun]:
    return _state(request).operations.deleted_runs()


@router.post("/runs/deleted/{entry}/restore")
def restore_run(entry: str, request: Request) -> RunSummary:
    return _call(_state(request).operations.restore_run, entry)


@router.delete("/runs/deleted/{entry}")
def erase_deleted_run(entry: str, request: Request) -> None:
    _call(_state(request).operations.erase_deleted_run, entry)


@router.patch("/runs/{run_id}")
def rename_run(run_id: str, body: RunName, request: Request) -> None:
    _call(_state(request).operations.rename_run, run_id, body.name)


@router.delete("/runs/{run_id}")
def delete_run(run_id: str, request: Request) -> DeletedRunOut:
    return DeletedRunOut(entry=_call(_state(request).operations.delete_run, run_id))


@router.post("/runs/{run_id}/activate")
def activate_run(run_id: str, request: Request) -> None:
    _call(_state(request).operations.activate_run, run_id)


@router.get("/runs/{run_id}/ebst")
def get_run_ebst(run_id: str, request: Request) -> EbstConfig:
    return _call(_state(request).operations.get_run_ebst, run_id)


@router.put("/runs/{run_id}/ebst")
def set_run_ebst(run_id: str, body: EbstIn, request: Request) -> EbstAppliedOut:
    """Apply to all units; ``previous`` is what it replaced, for /ebst/restore."""
    config, previous = _call(
        _state(request).operations.set_run_ebst,
        run_id,
        body.model_dump(exclude_none=True),
    )
    return EbstAppliedOut(config=config, previous=previous)


@router.put("/runs/{run_id}/ebst/restore")
def restore_run_ebst(run_id: str, body: EbstRestoreIn, request: Request) -> EbstConfig:
    """Undo Apply to all units: put back the default and the units' setups it returned as ``previous``."""
    backup = EbstBackup(default=body.default, units=body.units)
    return _call(_state(request).operations.restore_run_ebst, run_id, backup)


@router.get("/runs/{run_id}/ruleset")
def get_run_ruleset(run_id: str, request: Request) -> RulesetOut:
    return RulesetOut(rules=_call(_state(request).operations.get_ruleset, run_id))


@router.put("/runs/{run_id}/ruleset")
def set_run_ruleset(run_id: str, body: RulesetIn, request: Request) -> RulesetOut:
    rules = [Rule(name=rule.name, description=rule.description, check=rule.check) for rule in body.rules]
    return RulesetOut(rules=_call(_state(request).operations.set_ruleset, run_id, rules))


@router.put("/runs/{run_id}/tags")
def set_run_tags(run_id: str, body: RunTagsIn, request: Request) -> RunTagsIn:
    """Replace the run's tags; the answer is them as kept (trimmed, without repeats)."""
    return RunTagsIn(tags=_call(_state(request).operations.set_run_tags, run_id, body.tags))


@router.get("/runs/{run_id}/units")
def list_units(run_id: str, request: Request) -> list[UnitOut]:
    pairs = _call(_state(request).operations.list_units, run_id)
    scores = _call(_state(request).operations.unit_scores, run_id)
    return [UnitOut.from_unit(key, unit, scores.get(key, 0)) for key, unit in pairs]


@router.put("/runs/{run_id}/units/{key}/ebst")
def set_unit_ebst(run_id: str, key: str, body: EbstIn, request: Request) -> UnitOut:
    unit = _call(
        _state(request).operations.set_unit_ebst,
        run_id,
        key,
        body.model_dump(exclude_none=True),
    )
    return UnitOut.from_unit(key, unit, _call(_state(request).operations.unit_scores, run_id).get(key, 0))


@router.put("/runs/{run_id}/marks")
def set_unit_marks(run_id: str, body: MarksIn, request: Request) -> list[UnitOut]:
    """Replace units' Roster marks; returns the units named, as saved."""
    units = _call(_state(request).operations.set_unit_marks, run_id, body.marks)
    scores = _call(_state(request).operations.unit_scores, run_id)
    return [UnitOut.from_unit(key, unit, scores.get(key, 0)) for key, unit in units.items()]


@router.put("/runs/{run_id}/units/{key}/plan")
def set_unit_plan(run_id: str, key: str, body: PlanIn, request: Request) -> UnitOut:
    unit = _call(_state(request).operations.set_unit_plan, run_id, key, body.model_dump())
    return UnitOut.from_unit(key, unit, _call(_state(request).operations.unit_scores, run_id).get(key, 0))


@router.get("/runs/{run_id}/plans")
def get_run_plans(run_id: str, request: Request) -> PlansOut:
    return PlansOut(plans=_call(_state(request).operations.list_plans, run_id))


@router.put("/runs/{run_id}/plans/{key}")
def set_run_plan(run_id: str, key: str, body: PlanIn, request: Request) -> UnitPlan:
    if not PLAN_KEY.fullmatch(key):
        raise HTTPException(422, "Plans are kept under a character's key.")
    return _call(_state(request).operations.set_plan, run_id, key, body.model_dump())


@router.post("/window/show")
def show_window(request: Request) -> None:
    window = _state(request).operations.window
    if window is None:
        raise HTTPException(404, "No desktop window is available.")
    try:
        window.show()
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.post("/quit")
def quit_app(request: Request, after_response: BackgroundTasks) -> dict:
    """Quit the app, once this response is sent. `pid`: the process to wait for, until its files are free."""
    quit_now = _state(request).quit_app
    if quit_now is None:
        raise HTTPException(404, "No desktop window is available.")
    after_response.add_task(quit_now)
    return {"pid": os.getpid()}


@router.get("/settings")
def get_settings(request: Request):
    settings = _state(request).operations.get_settings()
    if request.scope.get("companion"):
        return {key: value for key, value in settings.items() if key not in PC_ONLY_SETTINGS}
    return settings


@router.put("/settings")
def put_settings(body: SettingsIn, request: Request):
    return _state(request).operations.update_settings(body.model_dump(exclude_none=True))


@router.get("/auto")
def auto_status(request: Request) -> dict:
    return _state(request).operations.auto_status()


@router.post("/auto/sync-save")
def sync_save(request: Request) -> None:
    _state(request).operations.sync_save()


@router.get("/battle")
def current_battle(request: Request) -> dict:
    battle = _state(request).operations.current_battle()
    return {
        "battle": battle_out(battle, active=True, route=_state(request).operations.battle_route(battle))
        if battle
        else None
    }


@router.get("/storage")
def storage_report(request: Request) -> StorageReport:
    return _state(request).operations.storage_report()


@router.get("/battles/records")
def battle_records(request: Request) -> list[BattleSummary]:
    return _state(request).operations.battle_records()


@router.get("/runs/{run_id}/battles")
def run_battles(run_id: str, request: Request) -> list[dict]:
    battles = _call(_state(request).operations.run_battles, run_id)
    return [
        battle_out(battle, active=False, route=_state(request).operations.battle_route(battle))
        for battle in reversed(battles)
    ]


def _import_payload(body: dict, kind: str, fields: set[str]) -> None:
    """Accept supported current and legacy export names for this kind of data."""
    formats = {f"divine-pulse-{kind}", f"fe3h-tracker-{kind}"}
    if set(body) != fields or body.get("format") not in formats or body.get("version") != 1:
        raise HTTPException(422, "Unsupported or invalid import file.")


@router.get("/runs/{run_id}/export")
def export_run(run_id: str, request: Request) -> dict:
    return _call(_state(request).operations.export_run, run_id)


@router.post("/runs/import")
def import_run(body: dict, request: Request, name: str | None = None, overwrite: bool = False) -> RunSummary:
    _import_payload(body, "run", {"format", "version", "run", "battles"})
    try:
        source = Run.model_validate(body["run"])
        import_name = RunName(name=source.name if name is None else name).name
        battles = [Battle.model_validate(item) for item in body["battles"]]
        if any(battle.run_id != source.id for battle in battles):
            raise ValueError("A battle belongs to a different run.")
    except (ValidationError, TypeError, ValueError, KeyError) as exc:
        raise HTTPException(422, f"Invalid run file: {exc}") from exc
    return _call(_state(request).operations.import_run, source, battles, import_name, overwrite)


@router.get("/backup")
def backup(request: Request) -> dict:
    """Settings > Storage > Back up everything: every run with its battles, and the builds, in one file."""
    state = _state(request)
    return {**state.operations.backup(), "builds": [b.model_dump(mode="json") for b in state.builds.list()]}


@router.post("/backup/restore")
def restore_backup(body: dict, request: Request, replace: bool = False) -> dict:
    """Each run of a backup imported as a run export is; a damaged one is skipped, not fatal."""
    if body.get("format") != "divine-pulse-backup" or body.get("version") != 1 or not isinstance(body.get("runs"), list):
        raise HTTPException(422, "Unsupported or invalid backup file.")
    entries: list[tuple[Run, list[Battle]]] = []
    skipped: list[dict[str, str]] = []
    for item in body["runs"]:
        named = item.get("run") if isinstance(item, dict) else None
        name = named.get("name") if isinstance(named, dict) and isinstance(named.get("name"), str) else "A run"
        try:
            _import_payload(item, "run", {"format", "version", "run", "battles"})
            source = Run.model_validate(item["run"])
            RunName(name=source.name)
            battles = [Battle.model_validate(battle) for battle in item["battles"]]
            if any(battle.run_id != source.id for battle in battles):
                raise ValueError("A battle belongs to a different run.")
        except (HTTPException, ValidationError, TypeError, ValueError, KeyError, AttributeError):
            skipped.append({"name": name, "why": "it isn't a valid run in this backup"})
            continue
        entries.append((source, battles))
    result = _call(_state(request).operations.restore_backup, entries, replace)
    builds = restore_builds(_state(request).builds, body.get("builds"))
    return {**result, "skipped": skipped + result["skipped"], "builds": builds}


@router.get("/runs/{run_id}/battles/export")
def export_battles(run_id: str, request: Request) -> dict:
    return _call(_state(request).operations.export_battles, run_id)


@router.post("/runs/{run_id}/battles/import")
def import_battles(run_id: str, body: dict, request: Request) -> dict:
    _import_payload(body, "battles", {"format", "version", "battles"})
    try:
        battles = [Battle.model_validate(item) for item in body["battles"]]
    except (ValidationError, TypeError, ValueError, KeyError) as exc:
        raise HTTPException(422, f"Invalid battles file: {exc}") from exc
    ids = _call(_state(request).operations.import_battles, run_id, battles)
    return {"added": len(ids), "ids": ids}


@router.post("/runs/{run_id}/battles/discard")
def discard_battles(run_id: str, body: RestoreIn, request: Request) -> dict:
    return {"removed": _call(_state(request).operations.discard_battles, run_id, body.ids)}


@router.get("/runs/{run_id}/battles/duplicates")
def duplicate_battles(run_id: str, request: Request) -> dict:
    return _call(_state(request).operations.duplicate_groups, run_id)


@router.post("/runs/{run_id}/battles/duplicates/resolve")
def resolve_duplicates(run_id: str, body: DuplicatesResolveIn, request: Request) -> dict:
    return _call(_state(request).operations.resolve_duplicates, run_id, body.keep, body.discard)


@router.post("/runs/{run_id}/battles/restore")
def restore_battles(run_id: str, body: RestoreIn, request: Request) -> dict:
    return _call(_state(request).operations.restore_battles, run_id, body.ids)


@router.put("/runs/{run_id}/battles/{battle_id}/bookmarks")
def set_bookmarks(run_id: str, battle_id: str, body: BookmarksIn, request: Request) -> dict:
    saved = _call(_state(request).operations.set_bookmarks, run_id, battle_id, body.bookmarks)
    return {"bookmarks": [b.model_dump() for b in saved]}


@router.put("/runs/{run_id}/battles/{battle_id}/note")
def set_note(run_id: str, battle_id: str, body: NoteIn, request: Request) -> dict:
    return {"note": _call(_state(request).operations.set_note, run_id, battle_id, body.note)}


@router.delete("/runs/{run_id}/battles/{battle_id}")
def delete_battle(run_id: str, battle_id: str, request: Request) -> None:
    _call(_state(request).operations.delete_battle, run_id, battle_id)


@router.get("/memory/check")
def check_memory(request: Request) -> dict:
    return _state(request).operations.check_memory()


@router.get("/update")
def update_status(request: Request) -> dict:
    return _state(request).operations.update_status()


@router.get("/health")
def health() -> dict:
    return {"ok": True, "app": "divine-pulse", "version": __version__}


@router.get("/about")
def about(request: Request) -> dict:
    state = _state(request)
    return state.operations.about(desktop=state.desktop)


@router.get("/report")
def problem_report(request: Request) -> dict:
    """Settings > About > Copy problem report. Read-only; the app sends it nowhere."""
    state = _state(request)
    assets = state.game_import.status()
    if not assets.get("available"):
        game_files = "not imported" + (f" ({assets['error']})" if assets.get("error") else "")
    else:
        game_files = f"imported, game {assets.get('version') or 'version unknown'}" + (
            ", needs re-importing" if assets.get("outdated") else ""
        )
    return {"text": state.operations.problem_report(game_files)}


@router.post("/about/open-data-folder")
def open_data_folder(request: Request) -> None:
    try:
        _state(request).operations.open_data_folder()
    except OSError as exc:
        raise HTTPException(500, str(exc)) from exc


@router.get("/save-backups")
def save_backups(request: Request) -> dict:
    return _state(request).operations.save_backup_status()


@router.post("/save-backups/open")
def open_save_backups(request: Request) -> None:
    try:
        _state(request).operations.open_save_backups()
    except OSError as exc:
        raise HTTPException(500, str(exc)) from exc


def _snapshot_call[**P, R](operation: Callable[P, R], *args: P.args, **kwargs: P.kwargs) -> R:
    """A snapshot that can't be taken, found or restored (or the game is running) is a 409 with the reason."""
    try:
        return operation(*args, **kwargs)
    except RuntimeError as exc:
        raise HTTPException(409, str(exc)) from exc
    except OSError as exc:
        raise HTTPException(500, f"Couldn't reach the files: {exc}") from exc


@router.post("/save-backups/snapshots")
def take_save_snapshot(request: Request, body: SaveSnapshotIn) -> dict:
    return _snapshot_call(_state(request).operations.take_save_snapshot, body.save)


@router.post("/save-backups/restore")
def restore_save_snapshot(request: Request, body: SaveSnapshotIn) -> dict:
    return _snapshot_call(_state(request).operations.restore_save_snapshot, body.save, body.snapshot)


@router.post("/save-backups/delete")
def delete_save_snapshot(request: Request, body: SaveSnapshotIn) -> None:
    _snapshot_call(_state(request).operations.delete_save_snapshot, body.save, body.snapshot)


@router.post("/save-backups/undelete")
def undelete_save_snapshot(request: Request, body: SaveSnapshotIn) -> dict:
    return _snapshot_call(_state(request).operations.undelete_save_snapshot, body.save, body.snapshot)


KEEP_ALIVE = ": keep-alive\n\n"


@router.get("/events")
async def events(request: Request) -> StreamingResponse:
    runtime = _state(request)
    bus = runtime.events
    q = bus.subscribe()
    phone = bool(request.scope.get("companion"))

    def refused() -> bool:
        """A phone unpaired (or the companion turned off) while its stream is open: the token was good when it opened."""
        if not phone:
            return False
        companion = request.app.state.runtime.companion
        return not (companion.enabled and companion.token_ok(request.headers.get(TOKEN_HEADER.decode())))

    async def stream():
        try:
            # The notices are for the PC's window: a paired phone doesn't take them.
            notices = [] if phone else runtime.take_notices()
            yield f"event: hello\ndata: {json.dumps({'notices': notices})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    message = await asyncio.wait_for(q.get(), timeout=15)
                except TimeoutError:
                    message = KEEP_ALIVE
                if message is None or refused():
                    break
                # The keep-alive isn't an event, so a phone's list of events doesn't apply to it.
                if phone and message != KEEP_ALIVE:
                    message = phone_event(message)
                if message is not None:
                    yield message
                # A damaged save is often found after the window connected, when a page first reads it. A phone isn't told.
                if not phone and (notices := runtime.take_notices()):
                    yield f"event: notices\ndata: {json.dumps({'notices': notices})}\n\n"
        finally:
            bus.unsubscribe(q)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
