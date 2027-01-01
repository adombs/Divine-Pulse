"""Keeps a Fire Emblem Awakening run's units up to date from a Citra-family emulator (app/gamemem/awakening.py).

Only the roster is followed: how the game marks battles, deaths, units that left and which save is loaded isn't
known, so nothing is ever marked dead or gone. Three Houses' name matching and ability bonuses are left out: an
Awakening name or skill can read like a Three Houses one.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from typing import TYPE_CHECKING

from ..application.roster_tracking import RosterUpdates
from ..domain.changes import Outcome
from ..domain.games import GameId
from ..domain.handlers import apply_unit_stats
from ..domain.inventory import InventoryItem, InventoryKind
from ..domain.readings import AbilityInfo, UnitStatsReading
from ..domain.runs import Run
from ..domain.units import VALUE_KEYS, SkillProgress, unit_key
from ..events import EventBus
from ..gamemem.fe3h import GameMemoryError
from ..gamemem.units import SCREEN_TITLE as MEMORY_TITLE
from ..storage import NotFound, RunStore

if TYPE_CHECKING:
    from ..domain.units import WeaponKey
    from ..gamemem.awakening import AwakeningItem, AwakeningMemory, AwakeningSnapshot, AwakeningUnit

log = logging.getLogger(__name__)

OTHER_SAVE_MESSAGE = (
    "The game's avatar isn't this run's: another save seems to be loaded, so nothing is synced. "
    "Load this run's save, or switch to the run that belongs to it."
)


def new_memory() -> AwakeningMemory:
    from ..gamemem.awakening import AwakeningMemory

    return AwakeningMemory()


def army(snapshot: AwakeningSnapshot) -> list[AwakeningUnit]:
    """The player's units. A chapter's own stand-ins (the Premonition's Chrom and avatar) aren't theirs."""
    return [unit for unit in snapshot.units if not unit.chapter_only]


def weapon_ranks(unit: AwakeningUnit) -> dict[WeaponKey, SkillProgress]:
    from ..gamemem.awakening import weapon_rank

    ranks = {weapon: weapon_rank(exp) for weapon, exp in unit.weapon_exp.items()}
    return {weapon: SkillProgress(rank=rank, exp=exp) for weapon, (rank, exp) in ranks.items()}


def _inventory_item(item: AwakeningItem) -> InventoryItem:
    kind: InventoryKind = "other" if not item.type else "item" if item.type == "item" else "weapon"
    return InventoryItem(
        id=item.id, name=item.name, kind=kind, uses=item.uses, full=item.full or None, equipped=item.equipped,
        weapon=item.type if kind == "weapon" and item.type != "monster" else None,
    )


def to_reading(unit: AwakeningUnit) -> UnitStatsReading:
    """One unit as the app stores it. The game has no Charm."""
    name = unit.name or unit.pid
    return UnitStatsReading(
        screen=MEMORY_TITLE,
        name_candidates=[name],
        # Only the avatar gets a full name: it is how the run's avatar is told apart later (other_save).
        full_name=name if unit.avatar else None,
        values={key: unit.stats[key] for key in VALUE_KEYS if key in unit.stats},
        class_name=unit.class_name or None,
        gender=unit.gender or None,
        game_id=unit.character,
        level=unit.level,
        exp=unit.exp,
        weapon_ranks=weapon_ranks(unit),
        abilities=AbilityInfo(
            equipped=list(unit.skills),
            inventory=[_inventory_item(item) for item in unit.items],
        ),
    )


def other_save(run: Run, readings: list[UnitStatsReading]) -> bool:
    """Whether the game's avatar isn't the one this run was synced with. The avatar is all that tells saves apart for
    now: two saves whose avatars share a name and gender look the same."""
    known = [u for u in run.units.values() if u.game_id is not None and u.full_name]
    if not known or not readings:
        return False
    avatars = {(r.game_id, r.full_name.casefold()) for r in readings if r.full_name}
    return not any((u.game_id, u.full_name.casefold()) in avatars for u in known)


class _NoBonuses:
    def compute(self, equipped: list[str], personal: str, accessory: str | None) -> dict[str, int]:
        return {}


def _propose(reading: UnitStatsReading, run: Run) -> Outcome:
    def own_name(candidates: list[str], existing: list[str]) -> str:
        """The name as the game has it; numbered when another character of the run already goes by it."""
        name, n = candidates[0], 2
        while (unit := run.units.get(unit_key(name))) is not None and unit.game_id is not None:
            name, n = f"{candidates[0]} ({n})", n + 1
        return name

    return apply_unit_stats(reading, run, _NoBonuses(), own_name)


Publish = Callable[..., None]  # Scanner._publish_status(state, screen, seeing, message)


class AwakeningTracker:
    """The Scanner's Awakening side. Worker thread only."""

    def __init__(
        self,
        store: RunStore,
        events: EventBus,
        publish: Publish,
        lock: threading.RLock,
        memory: AwakeningMemory | None = None,
    ):
        self.store = store
        self.events = events
        self.publish = publish
        self.memory = memory
        self.updates = RosterUpdates(store, _propose)
        self.updates.lock = lock  # one lock for every roster write of the scanner
        self._game: tuple[str, tuple, GameId] | None = None  # (run id, run revision, its game)
        self.reset()

    def game_of(self, run_id: str) -> GameId:
        """The run's game, without copying the run on every read; "fe3h" when the run can't be read (the Three Houses
        side says why)."""
        revision = self.store.revision(run_id)
        if self._game is not None and revision is not None and self._game[:2] == (run_id, revision):
            return self._game[2]
        try:
            game = self.store.get(run_id).game
        except (NotFound, OSError, ValueError, TypeError):
            return "fe3h"
        self._game = (run_id, self.store.revision(run_id), game)
        return game

    def reset(self) -> None:
        """Forget what was read, so the next reads are compared and applied afresh."""
        self._pending: tuple[str, list[UnitStatsReading]] | None = None
        self._applied: tuple[str, list[UnitStatsReading]] | None = None
        self._shown: tuple[str, str | None, str] = ("watching", None, "")  # state, seeing, message
        self._watching = False

    def close(self) -> None:
        self.reset()
        if self.memory is not None:
            self.memory.close()

    def tick(self, run_id: str) -> None:
        if self.memory is None:
            self.memory = new_memory()
        try:
            snapshot = self.memory.read()
        except GameMemoryError as exc:
            if self._watching:
                self.events.publish("roster_warning", {"message": str(exc)})
            self.reset()
            self.publish("error", MEMORY_TITLE, message=str(exc))
            return
        readings, seen, repeated = [], set(), False
        for unit in army(snapshot):
            if unit.character in seen:  # one stored unit per character: a second would overwrite the first
                repeated = True
                continue
            seen.add(unit.character)
            readings.append(to_reading(unit))
        current = (run_id, readings)
        if current == self._applied:
            self._show()
        elif current != self._pending:
            self._pending = current  # changed since the last read: wait for the next read to agree
        else:
            self._apply(run_id, readings)
            if repeated:
                self.events.publish(
                    "roster_warning", {"message": "Some units share a character and only one of them was updated."}
                )

    def _show(self) -> None:
        state, seeing, message = self._shown
        self._watching = state == "watching"
        self.publish(state, MEMORY_TITLE, seeing, message)

    def _apply(self, run_id: str, readings: list[UnitStatsReading]) -> None:
        with self.updates.lock:
            try:
                run = self.store.get(run_id)
            except NotFound:
                self.publish("no_run", message=f"Active run '{run_id}' no longer exists.")
                return
            held = other_save(run, readings)
            result = None if held else self.updates.apply(run, readings)
        self._pending, self._applied = None, (run_id, readings)
        if result is None:
            log.info("Run %s: the game's avatar isn't the run's, nothing synced", run_id)
            self._shown = ("error", None, OTHER_SAVE_MESSAGE)
            self.events.publish("roster_warning", {"message": OTHER_SAVE_MESSAGE})
            self._show()
            return
        self._shown = ("watching", f"{len(readings)} unit{'s' if len(readings) != 1 else ''}", "")
        self._show()
        if result.warnings:
            self.events.publish("roster_warning", {"message": "\n".join(result.warnings)})
        if result.changes:
            single = result.changes[0] if len(result.changes) == 1 else None
            self.events.publish("units_changed", {"run_id": run_id, "unit_key": single.key if single else None})
