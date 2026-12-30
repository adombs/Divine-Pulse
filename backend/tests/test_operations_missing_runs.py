"""BackendOperations when a run isn't there (deleted in another window, or between a read and a write), and when
importing a run fails halfway: the API must answer RunMissing (404) and announce nothing, and an import must leave the
runs as they were. The in-memory repositories are test_application_operations.py's.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.application.operations import BackendOperations, RunInBattle, RunMissing, RunNameTaken
from app.application.ports import MissingRecord
from app.domain.units import Unit
from app.infrastructure.saved_models import Run
from test_application_operations import MemoryBattles, MemoryEvents, MemoryRuns, MemoryScanner, MemorySettings


class Runs(MemoryRuns):
    def save(self, run):
        self.values[run.id] = run.model_copy(deep=True)

    def unit_scores(self, run_id):
        self.get(run_id)
        return {}

    def apply_units(self, run_id, changed):
        run = self.get(run_id)
        run.units.update(changed)
        self.values[run_id] = run

    def deleted(self):
        return []

    def erase_deleted(self, entry):
        raise MissingRecord(entry)

    def restore_deleted(self, entry):
        raise MissingRecord(entry)


class Battles(MemoryBattles):
    """Battles of the runs that exist; listing a run that doesn't raises, as the file-backed repository does."""

    def __init__(self, runs: Runs):
        self.runs = runs
        self.stored: dict[str, list] = {}
        self.fail_saving = False
        self.vanished: set[str] = set()

    def list(self, run_id):
        if run_id not in self.runs.values or run_id in self.vanished:
            raise MissingRecord(run_id)
        return list(self.stored.get(run_id, []))

    def replace(self, run_id, battles):
        if self.fail_saving:
            raise OSError("disk full")
        self.stored[run_id] = list(battles)

    def extend(self, run_id, battles):
        self.stored.setdefault(run_id, []).extend(battles)

    def restore(self, run_id, ids):
        pass

    def set_bookmarks(self, run_id, battle_id, bookmarks):
        raise MissingRecord(battle_id)

    def set_note(self, run_id, battle_id, note):
        raise MissingRecord(battle_id)


class Scanner(MemoryScanner):
    def __init__(self):
        self.live = None

    def current_battle(self):
        return self.live


@pytest.fixture
def app(tmp_path):
    runs = Runs()
    battles = Battles(runs)
    scanner = Scanner()
    ops = BackendOperations(
        runs=runs,
        battles=battles,
        settings=MemorySettings(),
        events=MemoryEvents(),
        scanner=scanner,
        memory_check=SimpleNamespace(check=lambda: {"ok": True}),
        system=SimpleNamespace(open_folder=lambda _folder: None, platform="linux"),
        data_dir=tmp_path,
        version="1.6.0",
    )
    return SimpleNamespace(
        ops=ops, runs=runs, battles=battles, scanner=scanner, events=ops.events, settings=ops.settings
    )


def with_run(app, name="Azure Moon", **units) -> str:
    run_id = app.ops.create_run(name).id
    for key, unit in units.items():
        app.runs.values[run_id].units[key] = unit
    app.events.items.clear()
    return run_id


# --- a run that isn't there ------------------------------------------------------------------------------------------

MISSING = {
    "rename_run": lambda ops: ops.rename_run("gone", "New name"),
    "delete_run": lambda ops: ops.delete_run("gone"),
    "erase_deleted_run": lambda ops: ops.erase_deleted_run("gone.json"),
    "restore_run": lambda ops: ops.restore_run("gone.json"),
    "activate_run": lambda ops: ops.activate_run("gone"),
    "create_run copying it": lambda ops: ops.create_run("Copy", copy_from="gone"),
    "unit_scores": lambda ops: ops.unit_scores("gone"),
    "set_unit_ebst": lambda ops: ops.set_unit_ebst("gone", "felix", {}),
    "set_unit_marks": lambda ops: ops.set_unit_marks("gone", {}),
    "set_unit_plan": lambda ops: ops.set_unit_plan("gone", "felix", {}),
    "list_plans": lambda ops: ops.list_plans("gone"),
    "set_plan": lambda ops: ops.set_plan("gone", "felix", {}),
    "run_battles": lambda ops: ops.run_battles("gone"),
    "export_run": lambda ops: ops.export_run("gone"),
    "export_battles": lambda ops: ops.export_battles("gone"),
    "import_battles": lambda ops: ops.import_battles("gone", []),
    "set_bookmarks": lambda ops: ops.set_bookmarks("gone", "battle", []),
    "set_note": lambda ops: ops.set_note("gone", "battle", "A note"),
    "duplicate_groups": lambda ops: ops.duplicate_groups("gone"),
    "restore_battles": lambda ops: ops.restore_battles("gone", []),
    "discard_battles": lambda ops: ops.discard_battles("gone", []),
}


@pytest.mark.parametrize("call", MISSING.values(), ids=MISSING.keys())
def test_an_operation_on_a_missing_run_says_so_and_announces_nothing(app, call):
    kept = with_run(app, felix=Unit(name="Felix"))
    before = {k: v.model_dump() for k, v in app.runs.values.items()}
    with pytest.raises(RunMissing):
        call(app.ops)
    assert app.events.items == []
    assert {k: v.model_dump() for k, v in app.runs.values.items()} == before
    assert app.settings.get().active_run_id == kept


def deleted_on_write(*_args):
    raise MissingRecord("deleted meanwhile")


@pytest.mark.parametrize(
    ("method", "call"),
    [
        ("put_unit", lambda ops, run: ops.set_unit_ebst(run, "felix", {"defense": "flex"})),
        ("put_unit", lambda ops, run: ops.set_unit_plan(run, "felix", {})),
        ("apply_units", lambda ops, run: ops.set_unit_marks(run, {"felix": ["star"]})),
        ("rename", lambda ops, run: ops.rename_run(run, "Silver Snow")),
    ],
)
def test_a_run_deleted_between_the_read_and_the_save_says_so(app, method, call):
    run_id = with_run(app, felix=Unit(name="Felix"))
    setattr(app.runs, method, deleted_on_write)
    with pytest.raises(RunMissing):
        call(app.ops, run_id)
    assert app.events.items == []


def test_a_unit_change_that_fails_to_save_announces_nothing(app):
    run_id = with_run(app, felix=Unit(name="Felix"))

    def disk_full(*_args):
        raise OSError("disk full")

    app.runs.put_unit = disk_full
    with pytest.raises(OSError, match="disk full"):
        app.ops.set_unit_ebst(run_id, "felix", {"defense": "flex"})
    assert app.events.items == []


# --- deleting the active run -----------------------------------------------------------------------------------------


def test_deleting_the_active_run_makes_another_one_active(app):
    first = with_run(app, "Azure Moon")
    second = with_run(app, "Silver Snow")
    assert app.settings.get().active_run_id == first

    assert app.ops.delete_run(second) == second
    assert app.settings.get().active_run_id == first  # deleting another run leaves it alone
    third = with_run(app, "Verdant Wind")
    app.ops.delete_run(first)
    assert app.settings.get().active_run_id == third
    app.ops.delete_run(third)
    assert app.settings.get().active_run_id is None
    assert app.events.items == [("runs_changed", None)] * 2  # (with_run cleared the earlier ones)


# --- importing a run -------------------------------------------------------------------------------------------------


def source(**units) -> Run:
    return Run(id="from-file", name="Exported", units=dict(units))


def test_importing_under_a_taken_name_needs_overwrite(app):
    with_run(app, "Azure Moon")
    with pytest.raises(RunNameTaken, match='"Azure Moon"'):
        app.ops.import_run(source(), [], "azure moon")
    assert list(app.runs.values) == ["azure-moon"] and app.events.items == []


def test_the_run_being_recorded_cant_be_overwritten(app):
    run_id = with_run(app, "Azure Moon", felix=Unit(name="Felix"))
    app.scanner.live = SimpleNamespace(run_id=run_id)
    with pytest.raises(RunInBattle, match="^Finish the current battle"):
        app.ops.import_run(source(dimitri=Unit(name="Dimitri")), [], "Azure Moon", overwrite=True)
    assert set(app.runs.values[run_id].units) == {"felix"} and app.events.items == []


def test_another_run_can_be_overwritten_during_a_battle(app):
    recording = with_run(app, "Silver Snow")
    run_id = with_run(app, "Azure Moon", felix=Unit(name="Felix"))
    app.scanner.live = SimpleNamespace(run_id=recording)
    summary = app.ops.import_run(source(dimitri=Unit(name="Dimitri")), [], "Azure Moon", overwrite=True)
    assert summary.id == run_id and summary.name == "Azure Moon"
    assert set(app.runs.values[run_id].units) == {"dimitri"}
    assert app.events.items[-1] == ("battle", {"active": True, "history": True})


def test_an_overwrite_whose_battles_fail_to_save_puts_the_old_run_back(app):
    run_id = with_run(app, "Azure Moon", felix=Unit(name="Felix"))
    before = app.runs.values[run_id].model_dump()
    app.battles.fail_saving = True
    with pytest.raises(OSError, match="disk full"):
        app.ops.import_run(source(dimitri=Unit(name="Dimitri")), [], "Azure Moon", overwrite=True)
    assert app.runs.values[run_id].model_dump() == before
    assert app.events.items == []


def test_a_new_run_whose_battles_fail_to_save_is_taken_away_again(app):
    kept = with_run(app, "Azure Moon")
    app.battles.fail_saving = True
    with pytest.raises(OSError, match="disk full"):
        app.ops.import_run(source(), [], "Crimson Flower")
    assert list(app.runs.values) == [kept]
    assert app.settings.get().active_run_id == kept and app.events.items == []


def test_an_import_becomes_the_active_run_when_there_is_none(app):
    summary = app.ops.import_run(source(dimitri=Unit(name="Dimitri")), [], "Azure Moon")
    assert app.settings.get().active_run_id == summary.id
    assert summary.name == "Azure Moon" and set(app.runs.values[summary.id].units) == {"dimitri"}
    assert app.events.items == [("runs_changed", None), ("battle", {"active": False, "history": True})]
    # A second import doesn't take the active run away from the first.
    other = app.ops.import_run(source(), [], "Silver Snow")
    assert app.settings.get().active_run_id == summary.id != other.id


# --- records and services that aren't there --------------------------------------------------------------------------


def test_battle_records_skip_a_run_whose_battles_vanished(app):
    first = with_run(app, "Azure Moon")
    with_run(app, "Silver Snow")
    app.battles.vanished.add(first)
    assert app.ops.battle_records() == []  # no error: the other run is still read


def test_answers_when_updates_save_backups_or_storage_arent_available(app, tmp_path):
    assert app.ops.update_status() == {
        "current": "1.6.0", "latest": None, "url": None, "available": False, "checked": False,
    }  # fmt: skip
    status = app.ops.save_backup_status()
    assert status == {"sources": [], "folder": str(tmp_path / "save-backups"), "game_running": False, "saves": []}
    report = app.ops.storage_report()
    assert (report.folder, report.total, report.parts, report.runs) == (str(tmp_path), 0, [], [])
    for call in (
        lambda: app.ops.take_save_snapshot("eden"),
        lambda: app.ops.restore_save_snapshot("eden", "1"),
        lambda: app.ops.delete_save_snapshot("eden", "1"),
        lambda: app.ops.undelete_save_snapshot("eden", "1"),
    ):
        with pytest.raises(RuntimeError, match="^Game save backups aren't available here.$"):
            call()
