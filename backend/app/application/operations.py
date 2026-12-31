"""Complete user-facing operations, expressed against application ports."""

from __future__ import annotations


from dataclasses import dataclass, field
from collections.abc import Callable

from ..domain.battle import MAX_BOOKMARKS, MAX_NOTE, Battle, BattleBookmark
from pathlib import Path
from typing import Any
from uuid import uuid4

from ..domain import duplicates
from ..domain.text import normalize
from ..domain.ebst import EbstBackup, EbstConfig
from ..domain.games import GameId
from ..domain.runs import DeletedRun, Rule, Run, RunSummary
from ..domain.storage import StorageReport
from ..domain.records import BattleSummary, battle_summaries
from ..domain.membership import on_roster
from ..domain.units import Unit, UnitPlan
from .death_links import relink_deaths
from .problem_report import problem_lines, report_text
from .ports import (
    StorageMeter,
    BattleRepository,
    EventPublisher,
    GameDetection,
    GameMemoryCheck,
    LaunchWithGameSync,
    MissingRecord,
    RunRepository,
    ScannerOperations,
    SettingsRepository,
    SystemInformation,
    SaveBackupOperations,
    UpdateChecks,
    WindowOperations,
)


class OperationError(Exception):
    """Expected failure that an interface can map to its transport response."""


class RunMissing(OperationError):
    pass


class UnitMissing(OperationError):
    pass


class BattleMissing(OperationError):
    pass


class DuplicateInvalid(OperationError):
    pass


class RunNameTaken(OperationError):
    def __init__(self, name: str):
        self.name = name
        super().__init__(f'There is already a run called "{name}".')


class RunInBattle(OperationError):
    pass


@dataclass
class BackendOperations:
    runs: RunRepository
    battles: BattleRepository
    settings: SettingsRepository
    events: EventPublisher
    scanner: ScannerOperations
    memory_check: GameMemoryCheck
    system: SystemInformation
    data_dir: Path
    version: str
    window: WindowOperations | None = None
    route_resolver: Callable[[Battle], str | None] | None = None
    #: Changes whenever the game files the routes are worked out from do.
    route_version: Callable[[], tuple] | None = None
    quest_battles: frozenset[int] = frozenset()
    updates: UpdateChecks | None = None
    save_backups: SaveBackupOperations | None = None
    launch_with_game: LaunchWithGameSync | None = None
    game_detection: GameDetection | None = None
    storage: StorageMeter | None = None
    #: Each run's battle summaries, with the run name, history and game files they were made from (battle_records). Changed
    #: in place: every request works on its own copy of these operations (interface/runtime.py), sharing this one.
    summaries: dict[str, tuple[tuple, list[BattleSummary]]] = field(default_factory=dict, repr=False)

    def _unique_name(self, name: str, run_id: str | None = None) -> None:
        taken = next(
            (r for r in self.runs.list() if r.id != run_id and normalize(r.name) == normalize(name)),
            None,
        )
        if taken:
            raise RunNameTaken(taken.name)

    def list_runs(self) -> tuple[list[RunSummary], str | None]:
        return self.runs.list(), self.settings.get().active_run_id

    def create_run(self, name: str, copy_from: str | None = None, game: GameId = "fe3h") -> RunSummary:
        self._unique_name(name)
        try:  # looked up first: an unknown source creates nothing
            source = self.runs.get(copy_from) if copy_from else None
        except MissingRecord as exc:
            raise RunMissing from exc
        run = self.runs.create(name, game)
        if source:
            self.runs.set_ruleset(run.id, source.ruleset)
            if source.tags:
                self.runs.set_tags(run.id, source.tags)
        if source and source.game == game:  # plans name one game's characters
            # The new run has no roster yet, so a unit's plan waits with the others until that unit joins.
            plans = {**source.plans, **{k: u.plan for k, u in source.units.items() if u.plan != UnitPlan()}}
            for key, plan in plans.items():
                self.runs.set_plan(run.id, key, plan)
        if not self.settings.get().active_run_id:
            self.settings.update(active_run_id=run.id)
        self.events.publish("runs_changed")
        return RunSummary(
            id=run.id,
            name=run.name,
            game=run.game,
            unit_count=0,
            created_at=run.created_at,
            updated_at=run.updated_at,
            tags=list(source.tags) if source else [],
        )

    def get_run(self, run_id: str) -> RunSummary:
        try:
            run = self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        return RunSummary(
            id=run.id,
            name=run.name,
            game=run.game,
            unit_count=sum(map(on_roster, run.units.values())),
            created_at=run.created_at,
            updated_at=run.updated_at,
            route=run.route,
            tags=list(run.tags),
        )

    def rename_run(self, run_id: str, name: str) -> None:
        self._unique_name(name, run_id)
        try:
            self.runs.rename(run_id, name)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("runs_changed")

    def delete_run(self, run_id: str) -> str:
        """Delete a run and its battles; returns its Deleted runs entry, which restore_run brings back."""
        try:
            entry = self.runs.delete(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.battles.delete_run(run_id, entry)
        if self.settings.get().active_run_id == run_id:
            remaining = self.runs.list()
            self.settings.update(active_run_id=remaining[0].id if remaining else None)
        self.events.publish("runs_changed")
        return entry

    def deleted_runs(self) -> list[DeletedRun]:
        return self.runs.deleted()

    def erase_deleted_run(self, entry: str) -> None:
        try:
            self.runs.erase_deleted(entry)
        except MissingRecord as exc:
            raise RunMissing from exc

    def restore_run(self, entry: str) -> RunSummary:
        try:
            run = self.runs.restore_deleted(entry)
        except MissingRecord as exc:
            raise RunMissing from exc
        if not self.settings.get().active_run_id:
            self.settings.update(active_run_id=run.id)
        self.events.publish("runs_changed")
        return self.get_run(run.id)

    def activate_run(self, run_id: str) -> None:
        try:
            self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.settings.update(active_run_id=run_id)
        self.events.publish("runs_changed")
        self.events.publish("battle", {"active": self.scanner.current_battle() is not None})

    def get_run_ebst(self, run_id: str) -> EbstConfig:
        try:
            return self.runs.get(run_id).ebst_default
        except MissingRecord as exc:
            raise RunMissing from exc

    def set_run_ebst(self, run_id: str, changes: dict[str, Any]) -> tuple[EbstConfig, EbstBackup]:
        """Apply to all units: returns the new default and what it replaced, for Undo."""
        try:
            current = self.runs.get(run_id).ebst_default
            config = EbstConfig.model_validate({**current.model_dump(), **changes})
            previous = self.runs.set_ebst(run_id, config)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("units_changed", {"run_id": run_id})
        return config, previous

    def restore_run_ebst(self, run_id: str, backup: EbstBackup) -> EbstConfig:
        """Undo Apply to all units: the default and each unit still on the roster get back what they had."""
        try:
            self.runs.set_ebst(run_id, backup.default, backup.units)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("units_changed", {"run_id": run_id})
        return backup.default

    def get_ruleset(self, run_id: str) -> list[Rule]:
        try:
            return self.runs.get(run_id).ruleset
        except MissingRecord as exc:
            raise RunMissing from exc

    def set_ruleset(self, run_id: str, rules: list[Rule]) -> list[Rule]:
        try:
            saved = self.runs.set_ruleset(run_id, rules)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("runs_changed")
        return saved

    def set_run_tags(self, run_id: str, tags: list[str]) -> list[str]:
        try:
            saved = self.runs.set_tags(run_id, tags)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("runs_changed")
        return saved

    def list_units(self, run_id: str) -> list[tuple[str, Unit]]:
        try:
            run = self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        return list(run.units.items())

    def unit_scores(self, run_id: str) -> dict[str, int]:
        try:
            return self.runs.unit_scores(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc

    def _unit(self, run_id: str, key: str) -> tuple[Run, Unit]:
        try:
            run = self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        unit = run.units.get(key)
        if unit is None:
            raise UnitMissing(key)
        return run, unit

    def set_unit_ebst(self, run_id: str, key: str, changes: dict[str, Any]) -> Unit:
        _, unit = self._unit(run_id, key)
        config = EbstConfig.model_validate({**unit.ebst_config().model_dump(), **changes})
        update = {f"ebst_{field}": value for field, value in config.model_dump().items()}
        unit = Unit.model_validate({**unit.model_dump(), **update})
        try:
            self.runs.put_unit(run_id, key, unit)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("units_changed", {"run_id": run_id})
        return unit

    def set_unit_marks(self, run_id: str, marks: dict[str, list[str]]) -> dict[str, Unit]:
        """Replace the Roster marks of several units in one save (the Roster's Mark menu)."""
        try:
            run = self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        missing = next((key for key in marks if key not in run.units), None)
        if missing is not None:
            raise UnitMissing(missing)
        changed = {
            key: run.units[key].model_copy(update={"marks": list(wearing)})
            for key, wearing in marks.items()
            if run.units[key].marks != wearing
        }
        if changed:
            try:
                self.runs.apply_units(run_id, changed)
            except MissingRecord as exc:
                raise RunMissing from exc
            self.events.publish("units_changed", {"run_id": run_id})
        return {key: changed.get(key, run.units[key]) for key in marks}

    def set_unit_plan(self, run_id: str, key: str, plan: dict[str, Any]) -> Unit:
        """Replace a unit's plan (the Roster's Planner)."""
        _, unit = self._unit(run_id, key)
        unit = Unit.model_validate({**unit.model_dump(), "plan": plan})
        try:
            self.runs.put_unit(run_id, key, unit)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("units_changed", {"run_id": run_id, "unit_key": key})
        return unit

    def list_plans(self, run_id: str) -> dict[str, UnitPlan]:
        """Plans for characters not on the roster yet, by Characters page key."""
        try:
            return dict(self.runs.get(run_id).plans)
        except MissingRecord as exc:
            raise RunMissing from exc

    def set_plan(self, run_id: str, key: str, plan: dict[str, Any]) -> UnitPlan:
        """Replace the plan of a character not on the roster yet; it moves to the unit when one joins under that key."""
        saved = UnitPlan.model_validate(plan)
        try:
            self.runs.set_plan(run_id, key, saved)
        except MissingRecord as exc:
            raise RunMissing from exc
        self.events.publish("units_changed", {"run_id": run_id})
        return saved


    def get_settings(self) -> dict[str, Any]:
        return self.settings.get().model_dump()

    def update_settings(self, changes: dict[str, Any]) -> dict[str, Any]:
        saved = self.settings.update(**changes)
        self.scanner.settings_changed()
        if self.updates is not None:
            self.updates.settings_changed()
        if self.save_backups is not None:
            self.save_backups.settings_changed()
        if self.launch_with_game is not None:
            self.launch_with_game.settings_changed()
        if self.window is not None:
            self.window.set_mode(saved.window_mode)
        return saved.model_dump()

    def update_status(self) -> dict[str, Any]:
        if self.updates is None:
            return {"current": self.version, "latest": None, "url": None, "available": False, "checked": False}
        return self.updates.status()

    def auto_status(self) -> dict[str, Any]:
        return self.scanner.auto_status()

    def sync_save(self) -> None:
        """Sync the game save held back from the active run with it anyway ("Sync with this Run")."""
        self.scanner.sync_save()

    def current_battle(self) -> Battle | None:
        return self.scanner.current_battle()

    def battle_route(self, battle: Battle) -> str | None:
        return self.route_resolver(battle) if self.route_resolver is not None else None

    def run_battles(self, run_id: str) -> list[Battle]:
        try:
            return self.battles.list(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc

    def storage_report(self) -> StorageReport:
        """How much disk space each part of the data folder and each run uses (Settings → Storage)."""
        if self.storage is None:
            return StorageReport(folder=str(self.data_dir), total=0, parts=[], runs=[])
        return self.storage.measure([(r.id, r.name) for r in self.runs.list()])

    def battle_records(self) -> list[BattleSummary]:
        """Every run's finished battles in a few fields, for personal bests across runs."""
        out: list[BattleSummary] = []
        runs = self.runs.list()
        routes = self.route_version() if self.route_version is not None else None
        for gone in set(self.summaries) - {run.id for run in runs}:
            self.summaries.pop(gone, None)
        for run in runs:
            try:
                version = (run.name, self.battles.revision(run.id), routes)
                kept = self.summaries.get(run.id)
                if kept is None or kept[0] != version:
                    battles = self.battles.list(run.id)
                    kept = (version, battle_summaries(run.id, run.name, battles, self.battle_route))
                if self.battles.revision(run.id) is not None:  # read from the file itself, not its backup
                    self.summaries[run.id] = kept
            except MissingRecord:
                continue
            out.extend(kept[1])
        return out

    def delete_battle(self, run_id: str, battle_id: str) -> None:
        """Take a battle out of the history, setting it aside as a discarded copy so restore_battles can undo it."""
        try:
            moved = self.battles.discard(run_id, [battle_id])
        except MissingRecord as exc:
            raise BattleMissing from exc
        if not moved:
            raise BattleMissing
        self._history_changed()

    def set_bookmarks(self, run_id: str, battle_id: str, bookmarks: list[BattleBookmark]) -> list[BattleBookmark]:
        """Replace a recorded battle's bookmarks: one per log row (the last given wins), in time order, at most
        MAX_BOOKMARKS."""
        self._require_run(run_id)
        by_key = {b.key: b.model_copy(update={"label": " ".join(b.label.split())}) for b in bookmarks}
        kept = sorted(by_key.values(), key=lambda b: b.t)[:MAX_BOOKMARKS]
        try:
            saved = self.battles.set_bookmarks(run_id, battle_id, kept)
        except MissingRecord as exc:
            raise BattleMissing from exc
        self._history_changed()
        return saved

    def set_note(self, run_id: str, battle_id: str, note: str) -> str | None:
        """Set a recorded battle's note, its spaces tidied line by line and blank lines dropped; an empty one clears it."""
        self._require_run(run_id)
        lines = [" ".join(line.split()) for line in note.splitlines()]
        tidied = "\n".join(line for line in lines if line)[:MAX_NOTE] or None
        try:
            saved = self.battles.set_note(run_id, battle_id, tidied)
        except MissingRecord as exc:
            raise BattleMissing from exc
        self._history_changed()
        return saved

    def duplicate_groups(self, run_id: str) -> dict[str, Any]:
        self._require_run(run_id)
        history = self.battles.list(run_id)
        return {"groups": [_group_out(group) for group in duplicates.groups(history, self.quest_battles)]}

    def resolve_duplicates(self, run_id: str, keep: str, discard: list[str]) -> dict[str, Any]:
        """Keep one copy of a battle and set the other copies aside."""
        self._require_run(run_id)
        known = {b.id for b in self.run_battles(run_id)}
        if keep in discard:
            raise DuplicateInvalid("The battle to keep can't also be discarded.")
        if keep not in known or any(i not in known for i in discard):
            raise DuplicateInvalid("A battle is not in this run's history.")
        self.battles.discard(run_id, discard)
        relink_deaths(self.runs, run_id, self.battles.list(run_id), self.events)
        self._history_changed()
        return self.duplicate_groups(run_id)

    def restore_battles(self, run_id: str, ids: list[str]) -> dict[str, Any]:
        self._require_run(run_id)
        self.battles.restore(run_id, ids)
        relink_deaths(self.runs, run_id, self.battles.list(run_id), self.events)
        self._history_changed()
        return self.duplicate_groups(run_id)

    def _require_run(self, run_id: str) -> None:
        try:
            self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc

    def _history_changed(self) -> None:
        self.events.publish("battle", {"active": self.scanner.current_battle() is not None, "history": True})

    def export_run(self, run_id: str) -> dict[str, Any]:
        try:
            run = self.runs.get(run_id)
            battles = self.battles.list(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        return {"format": "divine-pulse-run", "version": 1, "run": run.model_dump(mode="json"),
                "battles": [battle.model_dump(mode="json") for battle in battles]}

    def backup(self) -> dict[str, Any]:
        """Every run with its battles, each as its own run export; a run that can't be read is named in `skipped`
        instead of failing the whole backup. Deleted runs and set-aside battles are left out (they are Undo copies)."""
        runs: list[dict[str, Any]] = []
        skipped: list[str] = []
        for summary in self.runs.list():
            try:
                runs.append(self.export_run(summary.id))
            except (RunMissing, OSError, ValueError):
                skipped.append(summary.name)
        return {"format": "divine-pulse-backup", "version": 1, "runs": runs, "skipped": skipped}

    def restore_backup(self, entries: list[tuple[Run, list[Battle]]], replace: bool) -> dict[str, list[dict[str, str]]]:
        """Each run of a backup through `import_run`: one with the same name as a run here replaces it when `replace`,
        or comes in beside it as "<name> (restored)". One that can't be imported is skipped, with why."""
        added: list[dict[str, str]] = []
        replaced: list[dict[str, str]] = []
        skipped: list[dict[str, str]] = []
        for source, battles in entries:
            taken = {normalize(run.name) for run in self.runs.list()}
            exists = normalize(source.name) in taken
            name = source.name if not exists or replace else _free_name(source.name, taken)
            try:
                summary = self.import_run(source, battles, name, overwrite=exists and replace)
            except OperationError as exc:
                skipped.append({"name": source.name, "why": str(exc)})
                continue
            except OSError:  # The runs before it are in already: say which one isn't, instead of failing them all.
                skipped.append({"name": source.name, "why": "it couldn't be written to the data folder"})
                continue
            (replaced if exists and replace else added).append({"id": summary.id, "name": summary.name})
        return {"added": added, "replaced": replaced, "skipped": skipped}

    def export_battles(self, run_id: str) -> dict[str, Any]:
        return {"format": "divine-pulse-battles", "version": 1,
                "battles": [battle.model_dump(mode="json") for battle in self.run_battles(run_id)]}

    def import_run(self, source: Run, battles: list[Battle], name: str, overwrite: bool = False) -> RunSummary:
        existing = next((run for run in self.runs.list() if normalize(run.name) == normalize(name)), None)
        if existing and not overwrite:
            raise RunNameTaken(existing.name)
        live = self.scanner.current_battle()
        if existing and live and live.run_id == existing.id:
            raise RunInBattle("Finish the current battle before overwriting this run.")
        previous = self.runs.get(existing.id) if existing else None
        run_id = existing.id if existing else self.runs.create(name).id
        imported = source.model_copy(deep=True, update={"id": run_id, "name": name})
        copies = [battle.model_copy(deep=True, update={"id": uuid4().hex, "run_id": run_id}) for battle in battles]
        # The battles have new ids here: a dead unit's link to the battle where it fell follows its battle.
        ids = {battle.id: copy.id for battle, copy in zip(battles, copies, strict=True)}
        for unit in imported.units.values():
            if unit.death is not None and unit.death.battle_id is not None:
                unit.death.battle_id = ids.get(unit.death.battle_id)
        try:
            self.runs.save(imported)
            self.battles.replace(run_id, copies)
        except Exception:
            if previous is None:
                self.runs.delete(run_id)
            else:
                self.runs.save(previous)
            raise
        if not self.settings.get().active_run_id:
            self.settings.update(active_run_id=imported.id)
        self.events.publish("runs_changed")
        self.events.publish("battle", {"active": live is not None, "history": True})
        return self.get_run(imported.id)

    def import_battles(self, run_id: str, battles: list[Battle]) -> list[str]:
        """Add copies of the battles to the run's history with new ids, and return those ids (Undo takes them back out)."""
        try:
            self.runs.get(run_id)
        except MissingRecord as exc:
            raise RunMissing from exc
        copies = [battle.model_copy(deep=True, update={"id": uuid4().hex, "run_id": run_id}) for battle in battles]
        if copies:
            self.battles.extend(run_id, copies)
            self.events.publish("battle", {"active": self.scanner.current_battle() is not None, "history": True})
        return [copy.id for copy in copies]

    def discard_battles(self, run_id: str, ids: list[str]) -> int:
        """Take these battles out of the history (Undo after an import), setting them aside like a deleted battle.
        Ids no longer in the history are skipped; returns how many were taken out."""
        self._require_run(run_id)
        moved = self.battles.discard(run_id, ids)
        if moved:
            relink_deaths(self.runs, run_id, self.battles.list(run_id), self.events)
            self._history_changed()
        return len(moved)

    def games(self) -> dict[str, Any]:
        """The Games and emulators section: what is supported, what is running, the player's emulator paths."""
        paths = list(getattr(self.settings.get(), "emulator_paths", None) or [])
        if self.game_detection is None:
            return {"games": [], "running": [], "paths": [{"path": p, "exists": False, "program": ""} for p in paths],
                    "emulators": []}
        return self.game_detection.overview(paths)

    def check_memory(self) -> dict[str, Any]:
        return self.memory_check.check()

    def about(self, desktop: bool) -> dict[str, Any]:
        return {
            "version": self.version,
            "data_dir": str(self.data_dir),
            "desktop": desktop,
            "platform": self.system.platform,
        }

    def problem_report(self, game_files: str) -> str:
        """Settings > About > Copy problem report: the app, the game connection and the log's recent problems, with
        the home folder and user name taken out (problem_report.py). `game_files` is the import's state in words."""
        settings = self.settings.get()
        auto = self.scanner.auto_status() if self.scanner is not None else {}
        facts = {
            "Version": self.version,
            "Platform": self.system.platform,
            "Game setting": settings.memory_reader,
            "Tracker": auto.get("state"),
            "Tracker message": auto.get("message") or "none",
            "Game files": game_files,
            "Active run": "yes" if settings.active_run_id else "no",
        }
        problems = problem_lines(self.system.text_lines(self.data_dir / "tracker.log"))
        return report_text(facts, problems, self.system.home_folder(), self.system.user_name())

    def open_data_folder(self) -> None:
        self.system.open_folder(self.data_dir)

    def save_backup_status(self) -> dict[str, Any]:
        if self.save_backups is None:
            return {"sources": [], "folder": str(self.data_dir / "save-backups"), "game_running": False, "saves": []}
        return self.save_backups.status()

    def take_save_snapshot(self, source_id: str) -> dict[str, Any]:
        return self._save_backups().take(source_id)

    def restore_save_snapshot(self, source_id: str, snapshot_id: str) -> dict[str, Any]:
        return self._save_backups().restore(source_id, snapshot_id)

    def delete_save_snapshot(self, source_id: str, snapshot_id: str) -> None:
        self._save_backups().delete(source_id, snapshot_id)

    def undelete_save_snapshot(self, source_id: str, snapshot_id: str) -> dict[str, Any]:
        return self._save_backups().undelete(source_id, snapshot_id)

    def _save_backups(self) -> SaveBackupOperations:
        if self.save_backups is None:
            raise RuntimeError("Game save backups aren't available here.")
        return self.save_backups

    def open_save_backups(self) -> None:
        self.system.open_folder(self.save_backups.folder if self.save_backups is not None else self.data_dir / "save-backups")


def _group_out(group: duplicates.DuplicateGroup) -> dict[str, Any]:
    return {
        "scenario": group.scenario,
        "quest": group.quest,
        "name": group.name,
        "best": group.best.id,
        "battles": [
            {
                "id": b.id,
                "started_at": b.started_at.isoformat(),
                "ended_at": b.ended_at.isoformat() if b.ended_at else None,
                "seconds": b.seconds(),
                "turn": b.turn or 0,
                "enemies_defeated": b.enemies_defeated or 0,
                "enemies_start": b.enemies_start,
                "log_len": len(b.log),
            }
            for b in group.battles
        ],
    }


def _free_name(name: str, taken: set[str], limit: int = 60) -> str:
    """`name` with " (restored)", then " (restored 2)" and so on, kept within the run name's length."""
    for n in range(1, 1000):
        suffix = " (restored)" if n == 1 else f" (restored {n})"
        candidate = name[: limit - len(suffix)].rstrip() + suffix
        if normalize(candidate) not in taken:
            return candidate
    raise RunNameTaken(name)
