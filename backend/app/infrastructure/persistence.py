"""One JSON file per run in data/runs/ (RunStore), and the run's finished battles in data/battles/ (BattleStore)."""

from __future__ import annotations

import os
import re
import threading
import logging
from pathlib import Path
from collections.abc import Callable, Collection, Mapping

from pydantic import TypeAdapter

from ..domain.battle import Battle, BattleBookmark, BattleUnitStats
from ..domain.best_unit import best_unit, unit_scores
from ..domain.ebst import EbstBackup, EbstConfig
from ..domain.runs import MAIN_SCENARIOS, BestUnit, ChapterRef, DeletedRun, RunSummary
from ..domain.membership import on_roster
from ..domain.calendar import CalendarState
from ..domain.supports import SupportPoints
from ..domain.text import normalize
from ..domain.units import Unit, UnitPlan, byleth_look, now
from ..domain.runs import RosterSnapshot, Rule, Run, clean_tags, snapshot_roster
from ..domain.saves import Place, SaveFingerprint, SaveLineage, record
from dataclasses import dataclass
from datetime import datetime, timezone
from .saved_models import Run as SavedRun, decode_battle, decode_battles
import json
from .route_inference import route_of
from ..application.ports import MissingRecord
from .json_files import atomic_write_bytes, atomic_write_text, preserve_original, read_with_backup

_BATTLES = TypeAdapter(list[Battle])
log = logging.getLogger(__name__)


class NotFound(MissingRecord):
    pass


@dataclass(frozen=True)
class SavedRunSaves:
    """A run's name, last change and the checkpoints of its game saves."""

    id: str
    name: str
    updated_at: datetime
    saves: SaveLineage


RUN_NAME_MAX = 60
# A file in runs/deleted/: the run's ID, when it was deleted (UTC) and, for a second one that second, a number.
_DELETED = re.compile(r"[a-z0-9-]+?-(?P<when>\d{8}-\d{6})(-\d+)?")
_BATTLE_SUFFIXES = (".json", ".active.json", ".discarded.json")


def _slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "run"


def _route_snapshot(b: Battle) -> Battle:
    return Battle(
        id=b.id,
        run_id=b.run_id,
        started_at=b.started_at,
        ended_at=b.ended_at,
        scenario=b.scenario,
        map_name=b.map_name,
        units=[
            BattleUnitStats(
                key=u.key,
                name=u.name,
                character=u.character,
                guest=u.guest,
                class_name=u.class_name,
                level=u.level,
                start_level=u.start_level,
                start={},
                now={},
                on_map=u.on_map,
                damage_dealt=u.damage_dealt,
                healing_given=u.healing_given,
                defeats=u.defeats,
                adjutant_of=u.adjutant_of,
                class_id=u.class_id,
                female=u.female,
                look=u.look,
            )
            for u in b.units
        ],
    )


def _signature(path: Path) -> tuple | None:
    """What tells one version of a file from another without reading it; None when there is no file."""
    try:
        stat = path.stat()
    except OSError:
        return None
    return stat.st_mtime_ns, stat.st_size, stat.st_ino


def _renamed(content: bytes, run_id: str) -> bytes:
    """A battle file's content with every battle belonging to `run_id`; content that can't be read is left as it is."""
    try:
        data = json.loads(content)
        for battle in data if isinstance(data, list) else [data]:
            battle["run_id"] = run_id
    except (ValueError, TypeError):
        return content
    return json.dumps(data, indent=2).encode()


class RunStore:
    def __init__(self, runs_dir: Path):
        self.dir = runs_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._cache: dict[str, Run] = {}
        self.battles: BattleStore | None = None
        # Only route evidence and unit totals are retained, never the maps/logs of archived battles.
        self._route_evidence: dict[str, list[Battle]] = {}
        self._best_units: dict[str, BestUnit | None] = {}
        self._scores: dict[str, dict[str, int]] = {}

    def _path(self, run_id: str) -> Path:
        if not re.fullmatch(r"[a-z0-9-]+", run_id):
            raise NotFound(run_id)
        return self.dir / f"{run_id}.json"

    def _infer_route(self, run: Run) -> str | None:
        if run.id not in self._route_evidence:
            battles = self.battles.list(run.id) if self.battles else []
            active = self.battles.load_active(run.id) if self.battles else None
            self._route_evidence[run.id] = [_route_snapshot(b) for b in [*battles, *([active] if active else [])]]
        return route_of(run, self._route_evidence[run.id])

    def refresh_route(self, run_id: str, battle: Battle | None = None) -> None:
        with self._lock:
            self._best_units.pop(run_id, None)
            self._scores.pop(run_id, None)
            if battle is not None and run_id in self._route_evidence:
                evidence = self._route_evidence[run_id]
                evidence[:] = [b for b in evidence if b.id != battle.id]
                evidence.append(_route_snapshot(battle))
            else:
                self._route_evidence.pop(run_id, None)
            try:
                run = self.get(run_id)
            except NotFound:
                return
            if self._cache[run_id].route != run.route:
                self._save(run)

    def _save(self, run: Run, *, touch: bool = True) -> None:
        """Write the run. ``touch=False`` leaves its last-played time, which orders the runs, as it was."""
        run = Run.model_validate(run.model_dump())
        run.route = self._infer_route(run)
        if touch:
            run.updated_at = now()
        path = self._path(run.id)
        atomic_write_text(path, run.model_dump_json(indent=2), backup=True)
        self._cache[run.id] = run
        self._best_units.pop(run.id, None)  # its roster order breaks ties
        self._scores.pop(run.id, None)  # and its roster decides which guests count

    # Runs

    def revision(self, run_id: str) -> tuple | None:
        """Changes whenever the run does, and costs nothing (get() copies the run); None until the run is loaded."""
        with self._lock:
            run = self._cache.get(run_id)
            return None if run is None else (run.updated_at, len(self._route_evidence.get(run_id, ())))

    def get(self, run_id: str) -> Run:
        with self._lock:
            if run_id not in self._cache:
                path = self._path(run_id)
                if not path.exists():
                    raise NotFound(run_id)
                self._cache[run_id] = read_with_backup(path, SavedRun.model_validate_json)
            run = self._cache[run_id].model_copy(deep=True)
            run.route = self._infer_route(run)
            # Recover rosters saved with the old Holy Tomb rule, including when the game isn't running.
            story = [b for b in self._route_evidence.get(run_id, []) if b.scenario in MAIN_SCENARIOS]
            latest = max(story, key=lambda b: b.started_at, default=None)
            if latest and byleth_look(latest.scenario, in_battle=latest.ended_at is None) == "green":
                for key, unit in run.units.items():
                    if unit.game_id in (0, 1) or (unit.game_id is None and key == "byleth"):
                        unit.look = "green"
            return run

    def list(self) -> list[RunSummary]:
        with self._lock:
            runs = []
            for path in self.dir.glob("*.json"):
                try:
                    runs.append(self.get(path.stem))
                except NotFound:
                    continue  # not named as a run is: Finder's "<id> copy.json", or an AppleDouble "._<id>.json"
                except (OSError, ValueError, TypeError):
                    log.exception("Could not load run %s", path)
            runs.sort(key=lambda r: r.updated_at, reverse=True)
            return [
                RunSummary(
                    id=r.id,
                    name=r.name,
                    unit_count=sum(map(on_roster, r.units.values())),
                    created_at=r.created_at,
                    updated_at=r.updated_at,
                    route=r.route,
                    tags=list(r.tags),
                    calendar=r.calendar,
                    **self._battle_facts(r),
                )
                for r in runs
            ]

    def unit_scores(self, run_id: str) -> dict[str, int]:
        """Each unit's run score (see domain/best_unit.py), from the route evidence already held."""
        with self._lock:
            run = self.get(run_id)
            if run_id not in self._scores:
                self._scores[run_id] = unit_scores(self._route_evidence.get(run_id, []), run.units)
            return self._scores[run_id]

    def _battle_facts(self, run: Run) -> dict:
        """The run's finished battles, the newest main-story battle (finished or in progress) and its best unit, from
        the route evidence already held, so listing runs never reads the battle files again."""
        evidence = self._route_evidence.get(run.id, [])
        story = [b for b in evidence if b.scenario is not None and b.scenario in MAIN_SCENARIOS]
        latest = max(story, key=lambda b: b.started_at, default=None)
        if run.id not in self._best_units:
            self._best_units[run.id] = best_unit(evidence, run.units)
        return {
            "battle_count": sum(b.ended_at is not None for b in evidence),
            "last_chapter": ChapterRef(scenario=latest.scenario, name=latest.map_name) if latest else None,
            "best_unit": self._best_units[run.id],
        }

    def create(self, name: str) -> Run:
        with self._lock:
            base = _slug(name)
            run_id, n = base, 2
            while self._path(run_id).exists():
                run_id, n = f"{base}-{n}", n + 1
            run = Run(id=run_id, name=name.strip())
            self._save(run)
            return run.model_copy(deep=True)

    def save(self, run: Run) -> None:
        with self._lock:
            if not self._path(run.id).exists():
                raise NotFound(run.id)
            self._save(run)

    def rename(self, run_id: str, name: str) -> Run:
        with self._lock:
            run = self.get(run_id)
            run.name = name.strip()
            self._save(run)
            return run

    def delete(self, run_id: str) -> str:
        """Moves the run file into runs/deleted/ instead of erasing it; returns the entry it is kept under."""
        with self._lock:
            path = self._path(run_id)
            if not path.exists():
                raise NotFound(run_id)
            trash = self.dir / "deleted"
            trash.mkdir(exist_ok=True)
            stem = f"{run_id}-{now():%Y%m%d-%H%M%S}"
            entry, n = stem, 2
            while (trash / f"{entry}.json").exists():
                entry, n = f"{stem}-{n}", n + 1
            os.replace(path, trash / f"{entry}.json")
            path.with_suffix(path.suffix + ".bak").unlink(missing_ok=True)
            self._cache.pop(run_id, None)
            self._route_evidence.pop(run_id, None)
            self._best_units.pop(run_id, None)
            self._scores.pop(run_id, None)
            return entry

    def deleted(self) -> list[DeletedRun]:
        """The runs in runs/deleted/, the latest deletion first."""
        with self._lock:
            out = []
            for path in (self.dir / "deleted").glob("*.json"):
                stamp = _DELETED.fullmatch(path.stem)
                if not stamp:
                    continue
                try:
                    run = SavedRun.model_validate_json(path.read_text(encoding="utf-8"))
                    when = datetime.strptime(stamp["when"], "%Y%m%d-%H%M%S").replace(tzinfo=timezone.utc)
                except (OSError, ValueError, TypeError):
                    log.exception("Could not read deleted run %s", path)
                    continue
                out.append(
                    DeletedRun(
                        entry=path.stem,
                        name=run.name,
                        deleted_at=when,
                        unit_count=sum(map(on_roster, run.units.values())),
                        battle_count=self.battles.count_deleted(path.stem) if self.battles else 0,
                    )
                )
            out.sort(key=lambda r: (r.deleted_at, r.entry), reverse=True)
            return out

    def restore_deleted(self, entry: str) -> Run:
        """Bring a deleted run back with the battles kept for it. It never takes the place of another run: if its ID or
        name has been taken since, it gets a new one."""
        with self._lock:
            kept = self.dir / "deleted" / f"{entry}.json"
            if not _DELETED.fullmatch(entry) or not kept.exists():
                raise NotFound(entry)
            run = SavedRun.model_validate_json(kept.read_text(encoding="utf-8"))
            names = {normalize(r.name) for r in self.list()}
            name, n = run.name, 2
            while normalize(name) in names:
                suffix = f" ({n})"
                name, n = run.name[: RUN_NAME_MAX - len(suffix)].rstrip() + suffix, n + 1
            base = _slug(run.name)
            run_id, n = run.id, 2
            while self._path(run_id).exists() or (self.battles and self.battles.has_files(run_id)):
                run_id, n = f"{base}-{n}", n + 1
            if self.battles:  # battles first, and kept aside until the run is saved: a failure loses nothing
                self.battles.restore_run(entry, run_id)
            self._route_evidence.pop(run_id, None)
            run = Run.model_validate({**run.model_dump(), "id": run_id, "name": name})
            self._save(run, touch=False)  # coming back isn't playing it
            kept.unlink()
            if self.battles:
                self.battles.forget_deleted(entry)
            return run.model_copy(deep=True)

    def erase_deleted(self, entry: str) -> None:
        """Erase a deleted run for good, with the battles kept for it. It can't be brought back after this."""
        with self._lock:
            kept = self.dir / "deleted" / f"{entry}.json"
            if not _DELETED.fullmatch(entry) or not kept.exists():
                raise NotFound(entry)
            kept.unlink()
            if self.battles:
                self.battles.forget_deleted(entry)

    # Units

    def put_unit(self, run_id: str, key: str, unit: Unit) -> None:
        self.apply_units(run_id, {key: unit})

    def apply_units(self, run_id: str, units: Mapping[str, Unit | None]) -> None:
        """Apply a roster batch with one locked run load and one durable save.

        A missing value deletes the key when present. New units inherit the run's
        current eBST defaults, matching ``put_unit``.
        """
        with self._lock:
            run = self.get(run_id)
            changed = False
            for key, unit in units.items():
                if unit is None:
                    if key in run.units:
                        del run.units[key]
                        changed = True
                    continue
                if key not in run.units:
                    update = {
                        "ebst_offense": run.ebst_default.offense,
                        "ebst_defense": run.ebst_default.defense,
                        "ebst_stats": list(run.ebst_default.stats),
                        "ebst_multipliers": dict(run.ebst_default.multipliers),
                    }
                    # A character planned before joining brings that plan along.
                    planned = run.plans.pop(key, None)
                    if planned is not None and unit.plan == UnitPlan():
                        update["plan"] = planned
                    unit = unit.model_copy(update=update)
                run.units[key] = unit
                changed = True
            if not changed:
                return
            self._save(run)

    # Game saves (domain/saves.py)

    def save_lineages(self) -> list[SavedRunSaves]:
        """Every run's checkpoints of the game saves synced with it, newest run first."""
        with self._lock:
            out = []
            for path in self.dir.glob("*.json"):
                try:
                    self.get(path.stem)
                except (OSError, ValueError, TypeError, NotFound):
                    continue
                run = self._cache[path.stem]
                out.append(SavedRunSaves(run.id, run.name, run.updated_at, run.saves.model_copy(deep=True)))
            out.sort(key=lambda r: r.updated_at, reverse=True)
            return out

    def snapshot_roster(self, run_id: str) -> None:
        """Keep the run's roster as it stands, before a sync replaces it with a save the run wasn't following."""
        with self._lock:
            run = self.get(run_id)
            run.roster_snapshot = RosterSnapshot(units=snapshot_roster(run.units))
            self._save(run)

    def record_save(self, run_id: str, save: SaveFingerprint, place: Place | None, in_battle: bool) -> None:
        """Note the game save just synced with the run (saves.record)."""
        with self._lock:
            run = self.get(run_id)
            if record(run.saves, save, place, in_battle):
                self._save(run)

    def record_calendar(self, run_id: str, calendar: CalendarState) -> bool:
        """Keep the date and professor level just read from the game; whether they changed."""
        with self._lock:
            run = self.get(run_id)
            if run.calendar == calendar:
                return False
            run.calendar = calendar
            self._save(run)
            return True

    def record_supports(self, run_id: str, supports: list[SupportPoints]) -> bool:
        """Keep the support points just read from the game; whether they changed."""
        with self._lock:
            run = self.get(run_id)
            if run.supports == supports:
                return False
            run.supports = supports
            self._save(run)
            return True

    def set_ebst(
        self, run_id: str, config: EbstConfig, units: Mapping[str, EbstConfig] | None = None
    ) -> EbstBackup:
        """Set the future-unit default and every unit's eBST in one locked save, and return what they were.

        With ``units``, each unit named that is still on the roster gets its own setup back (Undo) and the rest keep
        theirs; without it, every unit gets ``config``.
        """
        with self._lock:
            run = self.get(run_id)
            backup = EbstBackup(
                default=run.ebst_default.model_copy(deep=True),
                units={key: unit.ebst_config() for key, unit in run.units.items()},
            )
            run.ebst_default = config.model_copy(deep=True)
            for key, unit in run.units.items():
                setup = config if units is None else units.get(key)
                if setup is None:
                    continue
                unit.ebst_offense = setup.offense
                unit.ebst_defense = setup.defense
                unit.ebst_stats = list(setup.stats)
                unit.ebst_multipliers = dict(setup.multipliers)
            self._save(run)
            return backup

    def set_plan(self, run_id: str, key: str, plan: UnitPlan) -> None:
        """Save the plan of a character not on the roster (an empty plan forgets it), in one locked save."""
        with self._lock:
            run = self.get(run_id)
            if plan == UnitPlan():
                if run.plans.pop(key, None) is None:
                    return
            else:
                run.plans[key] = plan.model_copy(deep=True)
            self._save(run)

    def set_ruleset(self, run_id: str, rules: list[Rule]) -> list[Rule]:
        """Replace the run's rules, in one locked save."""
        with self._lock:
            run = self.get(run_id)
            run.ruleset = [rule.model_copy() for rule in rules]
            self._save(run)
            return [rule.model_copy() for rule in run.ruleset]

    def set_tags(self, run_id: str, tags: list[str]) -> list[str]:
        """Replace the run's tags, in one locked save. Tagging an old run doesn't make it the last one played."""
        with self._lock:
            run = self.get(run_id)
            run.tags = clean_tags(tags)
            self._save(run, touch=False)
            return list(run.tags)


class BattleStore:
    """Finished battles, one JSON list per run in data/battles/<run id>.json (newest last).

    Checking a long run's battles takes far longer than reading the file, and most pages ask for them, so the last
    history listed is kept while its file stays the same. Changes always read the file itself, never the kept copy."""

    def __init__(self, battles_dir: Path):
        self.dir = battles_dir
        self._kept: tuple[Path, tuple, list[Battle]] | None = None  # one run only: a long history takes tens of MB
        self._unreadable: set[Path] = set()  # histories whose last read failed or came from the backup
        self.on_change: Callable[..., None] | None = None
        self._lock = threading.Lock()

    def _path(self, run_id: str) -> Path:
        if not re.fullmatch(r"[a-z0-9-]+", run_id):
            raise NotFound(run_id)
        return self.dir / f"{run_id}.json"

    def revision(self, run_id: str) -> tuple | None:
        """Changes whenever the run's history file does, whoever changed it; None without one, or when the last read of
        it failed or came from its backup (the next read may go better, with the file unchanged)."""
        path = self._path(run_id)
        return None if path in self._unreadable else _signature(path)

    def list(self, run_id: str) -> list[Battle]:
        """The run's finished battles. They are shared between callers: copy one before changing it."""
        with self._lock:
            path = self._path(run_id)
            signature = _signature(path)
            if signature is None:
                return []
            if self._kept is not None and self._kept[:2] == (path, signature):
                return self._kept[2][:]
            try:
                battles = decode_battles(path.read_text(encoding="utf-8"))
                self._kept = (path, signature, battles)
                self._unreadable.discard(path)
                return battles[:]
            except (OSError, ValueError, TypeError):
                self._unreadable.add(path)  # not kept: look at the file again next time
            try:
                return read_with_backup(path, decode_battles)
            except (OSError, ValueError, TypeError):
                log.exception("Could not load battle history %s", path)
                return []

    def add(self, battle: Battle) -> None:
        with self._lock:
            path = self._path(battle.run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            battles.append(battle)
            self._write(path, battles)
        if self.on_change:
            self.on_change(battle.run_id, battle)

    def extend(self, run_id: str, battles: list[Battle]) -> None:
        with self._lock:
            path = self._path(run_id)
            existing = read_with_backup(path, decode_battles) if path.exists() else []
            self._write(path, [*existing, *battles])
        if self.on_change:
            self.on_change(run_id)

    def replace(self, run_id: str, battles: list[Battle]) -> None:
        with self._lock:
            self._write(self._path(run_id), battles)
        if self.on_change:
            self.on_change(run_id)

    def delete(self, run_id: str, battle_id: str) -> None:
        with self._lock:
            path = self._path(run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            kept = [b for b in battles if b.id != battle_id]
            if len(kept) == len(battles):
                raise NotFound(battle_id)
            self._write(path, kept)
        if self.on_change:
            self.on_change(run_id)

    def set_bookmarks(self, run_id: str, battle_id: str, bookmarks: list[BattleBookmark]) -> list[BattleBookmark]:
        """Replace a recorded battle's bookmarks; raises NotFound when the run has no such battle."""
        self._update_battle(run_id, battle_id, {"bookmarks": bookmarks})
        return bookmarks

    def set_note(self, run_id: str, battle_id: str, note: str | None) -> str | None:
        """Set or clear (None) a recorded battle's note; raises NotFound when the run has no such battle."""
        self._update_battle(run_id, battle_id, {"note": note})
        return note

    def _update_battle(self, run_id: str, battle_id: str, update: dict) -> None:
        """Change fields of one recorded battle, leaving the rest of it and the other battles as they are."""
        with self._lock:
            path = self._path(run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            at = next((i for i, b in enumerate(battles) if b.id == battle_id), None)
            if at is None:
                raise NotFound(battle_id)
            battles[at] = battles[at].model_copy(update=update)
            self._write(path, battles)

    # Copies of a battle the user (or "keep best") set aside, in data/battles/<run id>.discarded.json.

    def _discarded_path(self, run_id: str) -> Path:
        return self._path(run_id).with_suffix(".discarded.json")

    def discarded(self, run_id: str) -> list[Battle]:
        with self._lock:
            path = self._discarded_path(run_id)
            if not path.exists():
                return []
            try:
                return read_with_backup(path, decode_battles)
            except (OSError, ValueError, TypeError):
                log.exception("Could not load discarded battles %s", path)
                return []

    def discard(self, run_id: str, ids: Collection[str]) -> list[str]:
        """Move battles out of the history into the discarded file; returns the ids moved (unknown ids are ignored)."""
        with self._lock:
            path = self._path(run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            moving = [b for b in battles if b.id in ids]
            if not moving:
                return []
            side = self._discarded_path(run_id)
            aside = read_with_backup(side, decode_battles) if side.exists() else []
            self._write(side, [*aside, *moving])  # set aside first: a failed second write loses nothing
            self._write(path, [b for b in battles if b.id not in ids])
        if self.on_change:
            self.on_change(run_id)
        return [b.id for b in moving]

    def restore(self, run_id: str, ids: Collection[str]) -> list[str]:
        """Move discarded battles back into the history (kept ordered by id); returns the ids moved."""
        with self._lock:
            side = self._discarded_path(run_id)
            aside = read_with_backup(side, decode_battles) if side.exists() else []
            moving = [b for b in aside if b.id in ids]
            if not moving:
                return []
            path = self._path(run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            self._write(path, sorted([*battles, *moving], key=lambda b: b.id))
            self._write(side, [b for b in aside if b.id not in ids])
        if self.on_change:
            self.on_change(run_id)
        return [b.id for b in moving]

    def take_latest(self, run_id: str, key: str) -> Battle | None:
        """Take the newest battle of the run out of the history if its battle key is `key` (to carry on with it)."""
        with self._lock:
            path = self._path(run_id)
            battles = read_with_backup(path, decode_battles) if path.exists() else []
            if not key or not battles or battles[-1].key != key:
                return None
            battle = battles.pop()
            self._write(path, battles)
            return battle

    def delete_run(self, run_id: str, entry: str) -> None:
        """Set a deleted run's battles aside in data/battles/deleted/<entry>/ (a new run with the same name gets the
        same ID, so they can't stay where they are)."""
        with self._lock:
            files = [p for p in self._run_files(run_id) if p.exists()]
            if not files:
                return
            aside = self.dir / "deleted" / entry
            aside.mkdir(parents=True, exist_ok=True)
            for path in files:  # kept without the run's ID: it may come back under another
                os.replace(path, aside / path.name.removeprefix(run_id).lstrip("."))

    def has_files(self, run_id: str) -> bool:
        return any(p.exists() for p in self._run_files(run_id))

    def count_deleted(self, entry: str) -> int:
        """The finished battles set aside for a deleted run."""
        path = self.dir / "deleted" / entry / "json"
        try:
            return len(read_with_backup(path, decode_battles)) if path.exists() else 0
        except (OSError, ValueError, TypeError):
            log.exception("Could not load battle history %s", path)
            return 0

    def restore_run(self, entry: str, run_id: str) -> None:
        """Copy the battles set aside for a deleted run back, as run `run_id`'s."""
        with self._lock:
            aside = self.dir / "deleted" / entry
            if not aside.is_dir():
                return  # deleted before battles were kept, or it had none
            for path in self._run_files(run_id):
                kept = aside / path.name.removeprefix(run_id).lstrip(".")
                if kept.exists():
                    atomic_write_bytes(path, _renamed(kept.read_bytes(), run_id), backup=True)

    def forget_deleted(self, entry: str) -> None:
        """Drop the set-aside copies of a run that has been restored or erased."""
        with self._lock:
            aside = self.dir / "deleted" / entry
            if not aside.is_dir():
                return
            for path in aside.iterdir():
                path.unlink()
            aside.rmdir()

    def _run_files(self, run_id: str) -> list[Path]:
        main = self._path(run_id)
        names = [main.with_name(run_id + suffix) for suffix in _BATTLE_SUFFIXES]
        return [*names, *(p.with_suffix(p.suffix + ".bak") for p in names)]

    # The battle in progress, saved so a restart of the tracker mid-battle can resume it.

    def _active_path(self, run_id: str) -> Path:
        return self._path(run_id).with_suffix(".active.json")

    def save_active(self, battle: Battle) -> None:
        with self._lock:
            self.dir.mkdir(parents=True, exist_ok=True)
            path = self._active_path(battle.run_id)
            atomic_write_text(path, battle.model_dump_json(), backup=True)
        if self.on_change:
            self.on_change(battle.run_id, battle)

    def load_active(self, run_id: str) -> Battle | None:
        with self._lock:
            path = self._active_path(run_id)
            if not path.exists():
                return None
            try:
                return read_with_backup(path, lambda text: decode_battle(json.loads(text)))
            except (OSError, ValueError, TypeError):
                log.exception("Could not read active battle %s; preserving the unreadable file.", path)
                try:
                    preserve_original(path, suffix=".broken.json")
                    path.unlink()
                except OSError:
                    log.exception("Could not preserve unreadable active battle %s.", path)
                return None

    def clear_active(self, run_id: str) -> None:
        with self._lock:
            path = self._active_path(run_id)
            path.unlink(missing_ok=True)
            path.with_suffix(path.suffix + ".bak").unlink(missing_ok=True)
        if self.on_change:
            self.on_change(run_id)

    def _write(self, path: Path, battles: list[Battle]) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        atomic_write_bytes(path, _BATTLES.dump_json(battles, indent=2), backup=True)
