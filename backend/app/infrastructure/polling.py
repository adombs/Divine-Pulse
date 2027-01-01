"""Background worker that reads FE3H running in an emulator (Eden) and keeps the active run up to date.
A Fire Emblem Awakening run is handed to awakening_tracking.py instead.

Every `auto_interval_s` (`battle_interval_s` during a battle) it reads the whole army from game memory
(app/gamemem). A change is applied once two reads in a row agree, and each poll that changed anything is
saved atomically. It also follows the battle in progress for the Battle page.

How a reading changes the data lives in app/handlers.py.
"""

from __future__ import annotations

import logging
import queue
import threading
import time
from dataclasses import dataclass
from functools import partial
from datetime import timedelta
from typing import TYPE_CHECKING

from ..domain.battle import (
    Battle,
    BattleEvent,
    BattleSample,
    continues,
)
from ..bonuses import BonusTable
from ..config import SettingsStore
from ..domain.settings import DEFAULT_BATTLE_INTERVAL, DEFAULT_ROSTER_INTERVAL
from ..events import EventBus
from .game_assets import game_assets
from . import game_tables
from ..gamemem.battle import FlagWatch
from ..gamemem.fe3h import ROSTER_SIZE, GameMemory, GameMemoryError, Snapshot, decode_dead, decode_player_birthday, decode_player_name, decode_roster, save_fingerprint
from ..gamemem.readers import emulators_for
from ..gamemem.recorder import BattleRecorder
from ..gamemem.units import SCREEN_TITLE as MEMORY_TITLE
from ..gamemem.units import GameData, to_reading, unit_name
from ..handlers import handle
from ..application.roster_tracking import RosterUpdates
from ..application.battle_tracking import BattleTracker
from ..application.death_links import relink_deaths
from .awakening_tracking import AwakeningTracker
from .battle_data import quest_battles
from .battle_scanning import build_sample
from .battle_scanning import _other_name, _stand_in, history_steps  # noqa: F401 (_stand_in, history_steps: still importable from here)
from .battle_support import DefaultBattleSupport
from ..domain import deaths, duplicates, membership
from ..domain.changes import UnitChange
from ..domain.runs import snapshot_roster
from ..domain.saves import Place, SaveFingerprint, compare, decode_units, locate
from ..domain.units import unit_key
from ..storage import BattleStore, NotFound, RunStore

if TYPE_CHECKING:
    from ..gamemem.awakening import AwakeningMemory

log = logging.getLogger(__name__)

NEEDS_IMPORT = "Import your game files first"
HELD_MESSAGE = "The game has a save from another run loaded: nothing is synced until you choose."
TITLE_MESSAGE = "Waiting for a save to be loaded in the game."


@dataclass(frozen=True)
class HeldSave:
    """A save held back from the active run: the roster and name bytes read, and the save they make."""

    run_id: str
    roster: bytes
    player_name: bytes
    save: SaveFingerprint


def _fresh(units: str) -> bool:
    """A checkpoint from before the first battle (saves.SaveFingerprint.fresh)."""
    return SaveFingerprint("", decode_units(units)).fresh


class Scanner:
    def __init__(
        self,
        store: RunStore,
        settings: SettingsStore,
        events: EventBus,
        bonuses: BonusTable,
        memory: GameMemory | None = None,
        battles: BattleStore | None = None,
        recorder: BattleRecorder | None = None,
        awakening_memory: AwakeningMemory | None = None,
    ):
        self.store = store
        self.settings = settings
        self.events = events
        self.bonuses = bonuses
        self.roster_updates = RosterUpdates(store, partial(handle, bonuses=bonuses))
        self._reader = settings.get().memory_reader
        self.memory = memory or GameMemory(emulators_for(self._reader))
        self._game_data: GameData | None = None
        self._game_generation: tuple | None = None
        # Battle in progress (game memory only): the tracker, finished battles' store, and the last sample seen
        # (a sample is used once two reads in a row agree, like unit updates).
        self.battle_store = battles
        self.recorder = recorder
        self._battles = BattleTracker(DefaultBattleSupport())
        self._battle_sample: BattleSample | None = None
        self._sample_made: tuple[tuple, BattleSample] | None = None  # the last battle sample and what it was made from
        self._flag_watch = FlagWatch()  # every unit's flags byte, read to read: unknown bits that change are logged
        self._battle_lock = threading.Lock()
        self._leftovers_checked: set[str] = set()  # runs checked for a battle that ended while the tracker was off
        self._jobs: queue.Queue[str | None] = queue.Queue()
        self._thread: threading.Thread | None = None
        # Worker thread only: a snapshot seen once (applied when the next read agrees),
        # and the (run id, snapshot) last applied, so an unchanged game isn't processed again.
        self._mem_pending: Snapshot | None = None
        self._mem_applied: tuple[str, Snapshot] | None = None
        self._mem_seeing: str | None = None  # e.g. "15 units", shown in the status
        # Worker thread only: a save the game holds that isn't the active run's (domain/saves.py), held back until the
        # player chooses, plays on with it or loads another; and the run to sync the next save with whatever it is.
        self._held: HeldSave | None = None
        self._forced: str | None = None
        self._save_prompt: dict | None = None  # what the page asks about the held save (auto_status)
        # Keys (in the active run) of the units in the battle in progress, read from game memory.
        self._battle: list[str] = []
        self._status = {"state": "off", "screen": None, "seeing": None, "message": ""}
        self._awakening = AwakeningTracker(
            store, events, self._publish_status, self.roster_updates.lock, awakening_memory
        )
        self._awakening_active = False  # worker thread only: the last read was of Awakening

    # Public API (thread-safe)

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._run, name="scanner", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Stop polling before releasing the memory connection and recorder."""
        self._jobs.put(None)
        if self._thread is not None:
            # Finish the current local memory read before its handles and event
            # loop are released. Closing the runtime must not leave a live worker.
            self._thread.join()
        else:
            self._close_resources()

    def _close_resources(self) -> None:
        try:
            self._end_battle()
        finally:
            try:
                self._awakening.close()
            finally:
                self._release_memory()

    def _release_memory(self) -> None:
        close = getattr(self.memory, "close", None)
        if close is not None:
            close()
        if self.recorder is not None:
            self.recorder.stop()

    def wake(self) -> None:
        """Read the game again straight away (and forget what was read so far)."""
        self._jobs.put("wake")

    def settings_changed(self) -> None:
        """Call after settings change so the loop picks them up immediately."""
        self.wake()
        self._publish_status(
            self._status["state"], self._status["screen"], self._status["seeing"], self._status["message"], force=True
        )

    def auto_status(self) -> dict:
        return {"battle": list(self._battle), **self._status, "save_prompt": self._save_prompt}

    def sync_save(self) -> None:
        """Sync the save the game holds with the active run, whichever run it belongs to ("Sync with this Run")."""
        self._jobs.put("sync")

    def current_battle(self) -> Battle | None:
        """A copy of the battle in progress in the active run (game memory only), or None."""
        run_id = self.settings.get().active_run_id
        with self._battle_lock:
            battle = self._battles.battle
            return battle.model_copy(deep=True) if battle and run_id and battle.run_id == run_id else None

    # Worker loop

    def _run(self) -> None:
        try:
            self._poll()
        finally:
            self._close_resources()

    def _poll(self) -> None:
        next_tick = time.monotonic()
        while True:
            try:
                job = self._jobs.get(timeout=max(0.0, next_tick - time.monotonic()))
            except queue.Empty:
                job = "tick"
            if job is None:
                return
            try:
                if job == "tick":
                    started = time.monotonic()
                    self._tick()
                    next_tick = started + self.tick_interval()  # (the interval counts from the start of the read)
                else:
                    next_tick = time.monotonic()
                    self._job(job)
            except Exception:  # never let the worker die
                log.exception("Read failed")
                try:
                    self._publish_status("error", MEMORY_TITLE, message="Lost contact with the game. Retrying…")
                except Exception:
                    log.exception("Could not report read failure")
                next_tick = time.monotonic() + self.tick_interval()

    def tick_interval(self) -> float:
        """Seconds to the next read: the battle interval while a battle is in progress."""
        return DEFAULT_BATTLE_INTERVAL if self._battles.active else DEFAULT_ROSTER_INTERVAL

    def _publish_status(
        self, state: str, screen: str | None = None, seeing: str | None = None, message: str = "", force: bool = False
    ) -> None:
        new = {"state": state, "screen": screen, "seeing": seeing, "message": message}
        if new != self._status or force:
            self._status = new
            self.events.publish("auto", self.auto_status())

    def _job(self, job: str) -> None:
        """A job other than a read: "sync" (sync_save) or "wake"."""
        if job == "sync":
            self._forced, self._held = self.settings.get().active_run_id, None
        self._reset()

    def _reset(self) -> None:
        self._mem_pending, self._mem_applied = None, None
        self._awakening.reset()

    def _use_reader(self, reader: str) -> None:
        """Look for the game in another program (Settings > Game) from the next read on."""
        if reader == self._reader:
            return
        self._reader = reader
        if isinstance(self.memory, GameMemory):
            self.memory.emulators = emulators_for(reader)
            self.memory.close()  # connects again, to the other program, on the next read
        self._reset()

    def _tick(self) -> None:
        settings = self.settings.get()
        self._use_reader(settings.memory_reader)
        if self.recorder is not None:
            self.recorder.set_limit(settings.max_recordings)
        if not settings.active_run_id:
            if self._battles.active:
                self._end_battle()  # battles belong to a run: none is followed without one
            self._publish_status("no_run", message="Create or select a run to start tracking.")
            return
        # Awakening needs no import of game files: it is told apart before that check.
        awakening = self._awakening.game_of(settings.active_run_id) == "fea"
        if awakening != self._awakening_active:
            self._switch_game(awakening)
        if awakening:
            self._awakening.tick(settings.active_run_id)
            return
        if not game_assets().available:
            # The memory tables come from the imported game files: without them nothing is read.
            self._mem_pending, self._battle = None, []
            self._end_battle()
            self._publish_status("error", MEMORY_TITLE, message=NEEDS_IMPORT)
            return
        with game_tables.pinned():  # one read of the game makes hundreds of table lookups: check the tables once
            self._memory_tick()

    def _switch_game(self, awakening: bool) -> None:
        """The active run is of the other game now: drop what was being followed and let go of that game."""
        self._awakening_active = awakening
        if not awakening:
            self._awakening.close()
            return
        self._end_battle()
        self._reset()
        self._held, self._forced, self._battle, self._mem_seeing = None, None, [], None
        self._set_save_prompt(None)
        close = getattr(self.memory, "close", None)
        if close is not None:
            close()

    # Game memory

    def _memory_tick(self) -> None:
        run_id = self.settings.get().active_run_id or ""
        try:
            snapshot = self.memory.read()
        except GameMemoryError as exc:
            if self._status["state"] == "watching":
                self.events.publish("roster_warning", {"message": str(exc)})
            self._mem_pending = None
            self._battle = []
            self._end_battle()  # the game is gone, so is the battle
            self._publish_status("error", MEMORY_TITLE, message=str(exc))
            return
        self._data()  # a new import/language must also refresh an otherwise unchanged snapshot
        if self._holding(run_id, snapshot):
            return
        self._track_battle(snapshot, run_id)
        if snapshot.on_title and not snapshot.in_battle and not self._battles.active:
            # The title screen: no save is loaded, whatever its stand-in roster holds (it changes as the title plays its
            # cutscenes). Nothing to sync and nothing to ask about, even for a run that follows any save.
            self._mem_pending, self._mem_applied = None, (run_id, snapshot)
            self._set_save_prompt(None)
            self._publish_status("watching", MEMORY_TITLE, message=TITLE_MESSAGE)
            return
        if self._mem_applied == (run_id, snapshot):
            self._publish_status("watching", MEMORY_TITLE, self._mem_seeing)
            return
        if snapshot != self._mem_pending:
            # Changed since the last read: wait for the next read to agree, so a unit caught halfway
            # through an update in game is never stored.
            self._mem_pending = snapshot
            return
        self._mem_pending = None
        self._apply_memory(snapshot)

    def _track_battle(self, snapshot: Snapshot, run_id: str) -> None:
        if not run_id:  # battles belong to a run: none is followed without one
            if self._battles.active:
                self._end_battle()
            return
        if not snapshot.in_battle and not self._battles.active:
            self._battle_sample = None
            self._record_battle()
            self._file_leftover_battle(run_id)
            return
        sample = self._sample_battle(snapshot, run_id)
        if sample != self._battle_sample:  # wait for the next read to agree
            self._battle_sample = sample
            self._record_battle()
            return
        pending = self._battles.battle is not None and self._battles.battle.roster_snapshot_pending
        if sample.army and (not self._battles.active or pending) and sample.turn != 0:
            if self._mem_pending == snapshot:
                self._apply_memory(snapshot)  # stable roster slots still contain the pre-battle units
            if not self._battles.active:
                self._resume_battle(sample, run_id)
        self.feed_battle(sample, run_id)
        self._record_battle()

    def feed_battle(self, sample: BattleSample, run_id: str) -> None:
        """Step the battle with one agreed sample: save it, file it when it ends, tell the page. Worker thread only
        (tools/demo_battle.py also feeds a scripted battle through it)."""
        with self._battle_lock:
            changed, finished = self._battles.update(sample, run_id)
            battle = self._battles.battle
            if battle is not None and battle.roster_snapshot_pending and sample.turn != 0:
                try:
                    roster = self.store.get(run_id).units
                    battle.roster_snapshot = snapshot_roster(roster)
                except NotFound:
                    battle.roster_snapshot = {}
                battle.roster_snapshot_pending = False
                changed = True
        if finished and self.recorder is not None:
            self.recorder.stop()
        self._save_battle(finished)
        if changed and self._battles.battle is not None and self.battle_store is not None:
            try:
                self.battle_store.save_active(self._battles.battle)
            except Exception:
                log.exception("Could not save the battle in progress")
        if changed or finished:
            self.events.publish("battle", {"active": self._battles.active})

    def _file_leftover_battle(self, run_id: str) -> None:
        """Outside a battle, a battle saved as in progress ended while the tracker wasn't running: file it in the
        history (checked once per run)."""
        if self.battle_store is None or run_id in self._leftovers_checked:
            return
        self._leftovers_checked.add(run_id)
        saved = self.battle_store.load_active(run_id)
        if saved is not None:
            self._close_leftover(saved)
            self.events.publish("battle", {"active": False})

    def _close_leftover(self, saved: Battle) -> None:
        last = saved.events[-1].t if saved.events else 0
        saved.ended_at = saved.started_at + timedelta(seconds=last)
        saved.events.append(
            BattleEvent(t=last, kind="end", text="Battle over (it ended while the tracker wasn't running)")
        )
        self._save_battle(saved)

    def _resume_battle(self, sample: BattleSample, run_id: str) -> None:
        """A battle is starting: carry on with the one saved before the tracker restarted, if it's the same battle
        (a saved battle that isn't this one ended while the tracker wasn't running: keep it in the history). Or the
        game is back in the battle it quit with a bookmark: carry on with that one, the run's newest."""
        if self.battle_store is None:
            return
        saved = self.battle_store.load_active(run_id)
        if saved is not None:
            if saved.key and saved.key == sample.key:
                with self._battle_lock:
                    self._battles.resume(saved)
                log.info("Resumed the battle that started at %s", saved.started_at)
                return
            self._close_leftover(saved)
        try:
            latest = self.battle_store.list(run_id)[-1:]
        except Exception:
            log.exception("Could not read the battle history")
            return
        if latest and continues(sample, latest[0]):
            battle = self.battle_store.take_latest(run_id, sample.key)
            if battle is not None:
                with self._battle_lock:
                    self._battles.reopen(battle)
                log.info(
                    "Back in the battle that started at %s (resumed from a bookmark): carrying on with it",
                    battle.started_at,
                )
                self.events.publish("battle", {"active": True})

    def _record_battle(self) -> None:
        """Save raw battle memory while a battle is in progress."""
        recorder = self.recorder
        if recorder is None:
            return
        battle = self._battles.battle
        if battle is None or not recorder.keep:
            if recorder.recording:
                recorder.stop()
            return
        if not recorder.recording:
            recorder.start(f"{battle.run_id}-{battle.id}")
        capture = getattr(self.memory, "capture_battle", None)
        data = capture() if capture else None
        if data:
            note = {
                "events": len(battle.events),
                "divine_pulses": battle.divine_pulses,
                "enemies": battle.enemies_now,
                "level_ups": battle.level_ups,
            }
            recorder.record(data, battle.seconds(), note)

    def _end_battle(self) -> None:
        with self._battle_lock:
            finished = self._battles.end()
        self._battle_sample = None
        if self.recorder is not None:
            self.recorder.stop()
        if finished:
            self._save_battle(finished)
            self.events.publish("battle", {"active": False})

    def _save_battle(self, battle: Battle | None) -> None:
        if battle is None or self.battle_store is None:
            return
        try:
            self.store.get(battle.run_id)
        except NotFound:  # the run was deleted during the battle
            self.battle_store.clear_active(battle.run_id)
            return
        try:
            self.battle_store.add(battle)
            self.battle_store.clear_active(battle.run_id)
        except Exception:
            log.exception("Could not save the battle")
            return
        self._settle_duplicates(battle)
        # Read the roster again now the battle is filed, even if it hasn't changed: a unit that died in it can now be
        # linked to where it fell (see _detect_deaths).
        self._mem_applied = None

    def _settle_duplicates(self, battle: Battle) -> None:
        """With "keep best" or "keep latest", a battle that is another copy of a one-time battle keeps one copy (the
        best, or the newest) and sets the others aside."""
        try:
            mode = self.settings.get().duplicate_battles
            if mode == "ask":
                return
            group = duplicates.group_of(battle, self.battle_store.list(battle.run_id), quest_battles())
            if group is None:
                return
            best = group.kept(mode)
            if best is None:
                return
            losers = [b.id for b in group.battles if b.id != best.id]
            moved = self.battle_store.discard(battle.run_id, losers)
            if not moved:
                return
            relink_deaths(self.store, battle.run_id, self.battle_store.list(battle.run_id), self.events)
            self.events.publish("battle", {"active": False, "history": True})
            self.events.publish(
                "duplicate_battles",
                {"run_id": battle.run_id, "name": group.name, "kept": best.id, "kept_turn": best.turn or 0,
                 "discarded": moved},
            )
        except Exception:
            log.exception("Could not settle the duplicate battles")

    def _sample_battle(self, snapshot: Snapshot, run_id: str) -> BattleSample:
        """The army units in the battle (on-screen values) and the other units on the map."""
        if not snapshot.in_battle:
            self._flag_watch.reset()
            return BattleSample(())
        data = self._data()
        battle_units = getattr(self.memory, "battle_units", None)
        pool = battle_units() if battle_units else []
        globals_ = getattr(self.memory, "battle_globals", None)
        located = globals_() if globals_ else {}
        self._log_flag_changes(pool, data, located.get("turn"))
        history = getattr(self.memory, "battle_history", None)
        read = history(pool) if history and pool else None
        lit_of = getattr(self.memory, "battle_lit", None)
        lit = lit_of() if lit_of and pool else None  # the tiles your side sees while the fog of war is up
        # The danger zones the game shows (gamemem/danger.py); after the history, whose arena finds the marks.
        danger_of = getattr(self.memory, "battle_danger", None)
        danger = danger_of() if danger_of and pool else None
        # Everything the sample is made of. Between two reads nothing in the game usually changed (most are
        # between actions), and then the sample is the one just made: working it out again is most of a read's cost.
        revision = self.store.revision(run_id)
        key = (snapshot, tuple(pool), located, read, lit, danger, id(data), revision)
        if revision is not None and self._sample_made is not None and self._sample_made[0] == key:
            return self._sample_made[1]
        sample = self._build_sample(snapshot, run_id, data, pool, located, read, lit, danger)
        self._sample_made = (key, sample)
        return sample

    def _build_sample(
        self, snapshot: Snapshot, run_id: str, data: GameData, pool: list, located: dict, read, lit=None, danger=None
    ) -> BattleSample:
        return build_sample(self.store, self.bonuses, self.memory, snapshot, run_id, data, pool, located, read, lit, danger)

    def _log_flag_changes(self, pool: list, data: GameData, turn: int | None) -> None:
        """Log every change, since the last read, in a bit of a unit's flags byte whose meaning isn't known yet
        (gamemem.battle.KNOWN_FLAG_BITS), with what the unit looked like then, to work out what the bit means."""
        for c in self._flag_watch.check(pool):
            u = c.unit
            name = (
                data.characters[u.character].name
                if u.character in data.characters
                else _other_name(u.character, data)[0]
            )
            what = (
                f"first seen with flags 0x{c.after:02x}, unknown bits 0x{c.unknown:02x} set"
                if c.before is None
                else f"flags 0x{c.before:02x} -> 0x{c.after:02x}, bits 0x{c.unknown:02x} "
                + ("set" if c.after & c.unknown == c.unknown else "cleared" if not c.after & c.unknown else "changed")
            )
            log.info(
                "Unknown unit flag: %s (character %d, class %d, slot %d, team %s) %s; turn %s, HP %s/%d, tile %s, %s, acted %s",
                name or "unit",
                u.character,
                u.class_id,
                u.slot,
                u.team,
                what,
                turn,
                u.hp,
                u.max_hp,
                (u.x, u.y),
                "off the map" if u.off_map else "on the map",
                u.acted,
            )

    def _data(self) -> GameData:
        generation = game_tables.generation()
        if self._game_data is None or generation != self._game_generation:
            self._game_data = GameData.load()
            self._game_generation = generation
            self._reset()
        return self._game_data

    def _apply_memory(self, snapshot: Snapshot) -> None:
        with self.roster_updates.lock:
            run_id = self.settings.get().active_run_id or ""
            if len(snapshot.roster) != ROSTER_SIZE:
                self._apply_roster(snapshot)  # (warns that the roster couldn't be read)
                return
            save = save_fingerprint(snapshot.roster, snapshot.player_name)
            decision = self._decide_save(run_id, save, snapshot)
            if decision is None:
                return
            place, keep_roster = decision
            try:
                if keep_roster:
                    self.store.snapshot_roster(run_id)
            except NotFound:
                pass
            self._apply_roster(snapshot)
            try:
                self.store.record_save(run_id, save, place, bool(snapshot.in_battle) or self._battles.active)
            except NotFound:
                pass
            if self._forced == run_id:
                self._forced = None
            self._set_save_prompt(None)

    # Game saves (domain/saves.py)

    def _decide_save(self, run_id: str, save: SaveFingerprint, snapshot: Snapshot) -> tuple[Place | None, bool] | None:
        """Whether the save the game holds may be synced with the active run: (where it sits in the run's saves,
        whether to keep the run's roster first), or None to hold it back and ask the player."""
        try:
            lineages = self.store.save_lineages()
        except Exception:
            log.exception("Could not read the runs' saves")
            lineages = []
        active = next((r for r in lineages if r.id == run_id), None)
        if active is None:
            return None, False  # (the run is gone: _apply_roster says so)
        playing = bool(snapshot.in_battle) or self._battles.active
        if save.blank and not playing and self._forced != run_id:
            # No save loaded yet (the title screen): nothing to sync, and nothing to ask about.
            self._mem_applied = (run_id, snapshot)
            self._set_save_prompt(None)
            return None
        place = locate(active.saves, save)
        if place is not None:
            # The run's save, or an older one of it (rolled back to quietly, keeping the roster it replaces).
            return place, place.kind == "between" and not snapshot.in_battle
        follows = bool(active.saves.checkpoints)
        if self._forced == run_id or (playing and not save.blank):
            # The player chose this run for the save, or plays on with it (a battle started): the run follows it.
            # A battle started with no save loaded (a new game's stand-in Byleth) asks first, below.
            return None, follows
        matches = [r for r in lineages if r.id != run_id and locate(r.saves, save) is not None]
        if not matches and (not follows or (save.fresh and all(_fresh(c.units) for c in active.saves.checkpoints))):
            # The run's first save: a new run, or a run from before saves were noted.
            return None, False
        self._held = HeldSave(run_id, snapshot.roster, snapshot.player_name, save)
        self._mem_applied = (run_id, snapshot)
        self._set_save_prompt(
            {
                "run_id": run_id,
                "matches": [{"id": r.id, "name": r.name, "updated_at": r.updated_at.isoformat()} for r in matches],
            }
        )
        return None

    def _holding(self, run_id: str, snapshot: Snapshot) -> bool:
        """While a save is held back: True to skip this read. Playing on with the save (a battle starts, or the
        roster moves on from it) syncs it with the active run; switching runs or loading another save decides
        again."""
        held = self._held
        if held is None:
            return False
        if snapshot.on_title and not snapshot.in_battle:
            # Back at the title screen: the save asked about isn't loaded any more. Ask again if one is loaded.
            self._held, self._mem_applied = None, (run_id, snapshot)
            self._set_save_prompt(None)
            return True
        if held.run_id != run_id or (snapshot.in_battle and not held.save.blank):
            if held.run_id == run_id:
                self._forced = run_id  # a battle started with the save: the run follows it
            self._held, self._mem_applied = None, None
            self._set_save_prompt(None)
            return False
        if snapshot.roster == held.roster and snapshot.player_name == held.player_name:
            self._publish_status("held", MEMORY_TITLE, message=HELD_MESSAGE)
            return True
        if snapshot != self._mem_pending:  # changed: wait for the next read to agree
            self._mem_pending = snapshot
            return True
        save = save_fingerprint(snapshot.roster, snapshot.player_name)
        if save.player == held.save.player and compare(save.units, held.save.units) == "ge":
            self._forced = run_id  # the player played on with the held save
        self._held, self._mem_applied = None, None  # otherwise another save was loaded: decide again
        self._set_save_prompt(None)
        return False

    def _set_save_prompt(self, prompt: dict | None) -> None:
        if prompt == self._save_prompt:
            return
        self._save_prompt = prompt
        if prompt is not None:
            self._status = {**self._status, "state": "held", "screen": MEMORY_TITLE, "seeing": None, "message": HELD_MESSAGE}
        self.events.publish("auto", self.auto_status())

    def _apply_roster(self, snapshot: Snapshot) -> None:
        """Save complete observations and warn about unreadable units."""
        run_id = self.settings.get().active_run_id or ""
        try:
            run = self.store.get(run_id)
        except NotFound:
            message = f"Active run '{run_id}' no longer exists."
            self._battle = []
            self._publish_status("no_run", message=message)
            return

        data = self._data()
        player_name = decode_player_name(snapshot.player_name)
        if len(snapshot.roster) != ROSTER_SIZE:
            self.events.publish("roster_warning", {"message": "The roster could not be read completely."})
            self._mem_applied = (run_id, snapshot)
            return
        decoded = decode_roster(snapshot.roster)
        roster = [unit for unit in decoded if unit.level and unit.raw["hp"]]
        if len(roster) != len(decoded):
            self.events.publish("roster_warning", {"message": "Some units could not be read and were not updated."})

        def readings():
            for unit in roster:
                stored = next((u for u in run.units.values() if u.game_id == unit.character), None)
                if stored is None:
                    stored = run.units.get(unit_key(unit_name(unit, data, player_name)))
                yield to_reading(
                    unit,
                    data,
                    self.bonuses,
                    player_name=player_name,
                    player_birthday=decode_player_birthday(snapshot.player_name),
                    current_personal=stored.personal_ability if stored else None,
                    scenario=snapshot.scenario,
                    in_battle=bool(snapshot.in_battle),
                    gambit_uses=uses.get(unit.character),
                )

        uses = dict(snapshot.gambit_uses)
        result = self.roster_updates.apply(run, readings())
        if decoded and not snapshot.in_battle and not self._battles.active:
            # A complete read of the roster between battles: the game marks who died.
            result.changes.extend(
                self._detect_deaths(run, {unit.character for unit in decoded}, set(decode_dead(snapshot.roster)))
            )
        changes = result.changes
        warnings, key_of = result.warnings, result.keys
        self._mem_applied = (run_id, snapshot)
        battle = [key_of[c] for c in snapshot.in_battle if c in key_of]
        self._battle = battle  # published with the status just below
        seeing = f"{len(roster)} unit{'s' if len(roster) != 1 else ''}"
        if snapshot.battle_units:
            seeing += f", {snapshot.battle_units} from the battle in progress"
        self._mem_seeing = seeing
        self._publish_status("watching", MEMORY_TITLE, seeing)

        if warnings:
            self.events.publish("roster_warning", {"message": "\n".join(warnings)})
        if changes:
            single = changes[0] if len(changes) == 1 else None
            self.events.publish("units_changed", {"run_id": run_id, "unit_key": single.key if single else None})


    def _detect_deaths(self, run, present: set[int], dead: set[int]) -> list[UnitChange]:
        """Mark the units the game marks dead as dead, and units back in the army alive as alive (domain/deaths.py), and
        record who is in the army (domain/membership.py).
        The battles (for where they fell) are only loaded when a unit has newly died."""
        battles = None
        if deaths.newly_dead(run.units, dead) and self.battle_store is not None:
            battles = self.battle_store.list(run.id)
        changed = deaths.detect(run.units, present, dead, battles)
        # Who is in the army: off the Roster when they left alive, back on it (all they have intact) when they return.
        changed.update(membership.detect({**run.units, **changed}, present))
        if not changed:
            return []
        out = [UnitChange(key, run.units[key], unit) for key, unit in changed.items()]
        try:
            self.store.apply_units(run.id, changed)
        except Exception:
            log.exception("Could not save the units' deaths")
            return []
        run.units.update(changed)
        for key, unit in changed.items():
            if not unit.in_army and unit.death is None:
                log.info("%s left the army: off the Roster", key)
            elif unit.death is not None:
                log.info("%s is dead (the game says so); fell in battle %s", key, unit.death.battle_id)
            else:
                log.info("%s is back in the army: alive", key)
        return out
