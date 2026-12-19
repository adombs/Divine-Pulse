"""Battle lifecycle and timeline coordination over domain observations."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime

from ..domain.battle import (
    BattleUnitStats,
    BattleEvent,
    LogEntry,
    Branch,
    EnemyStats,
    MapStep,
    TrendPoint,
    UnitThreat,
    Battle,
    ArmySample,
    EnemySample,
    HistoryStep,
    BattleSample,
    PAIRING_BUDGET_S,
    APPROXIMATE_CONFIDENCE,
    _gain_text,
    _plus_text,
    _looks_like_level_up,
)
from ..domain.outlook import outlook, turn_phase
from ..domain.units import VALUE_KEYS, now
from ..domain.combat import EQUIPMENT, BattleUnit
from .battle_replay import ReplayBuilder
from .battle_support import BattleSupport


def _battalion_fields(a: ArmySample) -> dict:
    """The battalion as a sample observed it, for BattleUnitStats: runtime state only with a named assignment."""
    named = bool(a.battalion)
    return {
        "battalion": a.battalion,
        "battalion_id": a.battalion_id if named else None,
        "battalion_exp": a.battalion_exp if named else None,
        "battalion_endurance": a.battalion_endurance if named else None,
        "gambit_uses": a.gambit_uses if named else None,
        "rattled": a.rattled,
    }


def _with_guests(sample: BattleSample) -> list:
    """The sample's pool records with guest units (in army_slots, but not the army's own records: Claude, Dimitri and
    Edelgard in A Skirmish at Dawn) on your side, as the fight pairing needs them: it only pairs units of opposite
    sides."""
    return [
        replace(u, army=True) if not u.army and u.slot in sample.army_slots else u
        for u in sample.units
    ]


def _acted_since(before: BattleUnit, after: BattleUnit, phase: int) -> bool:
    """Whether a unit has acted between two reads of `phase` (your units only act in yours, 0)."""
    if (before.team == 0) == (phase == 0) and after.acted and not before.acted:
        return True
    return before.team != 0 and not after.off_map and (before.x, before.y) != (after.x, after.y)


class BattleTracker:
    """Turns game-memory samples into battles. Not thread-safe: the scanner's worker owns it."""

    def __init__(self, support: BattleSupport) -> None:
        self.support = support
        self.frame = ReplayBuilder(support)  # the replay, the map and what each unit has left
        self.battle: Battle | None = None
        self._last: BattleSample | None = None
        self._pulse_screen = False  # the Divine Pulse screen was open since the last sample
        # Work out fights from HP changes when the game's history can't be read (Settings > Battles).
        self.estimate_fights = True
        self._reset_history()

    def _reset_history(self) -> None:
        # The game's history as last read, when each entry was first seen (seconds into the battle), and where
        # time was turned back: (position in the history, when).
        self._history: tuple[HistoryStep, ...] = ()
        self._history_times: list[float] = []
        self._pulse_marks: list[tuple[int, float]] = []
        # Where each unit stood when the turn began (by pool slot), for working out fights without the history.
        self._origins: dict[int, tuple[int, int]] = {}
        self._origins_turn: int | None = None
        self._enemy_phase = False  # this turn's enemy phase has begun (gamemem.pairing.enemy_phase_began)
        # When each history entry was first seen, from a battle saved before the tracker restarted (see resume).
        self._resumed_times: dict[int, float] = {}
        # Other units seen so far, on the map or off it (Battle.map_presence).
        self._presence_seen: set[str] = set()
        # The game files no history entry for the action that wins the map (see _settle_unfiled). Each unit's HP as
        # the history last left it, the newest read that matched it, and (when HP has changed without an entry
        # since) when that was first seen, the read it was last seen changing in, and what differed.
        self._history_hp: dict[str, int] = {}
        self._filed: tuple[BattleSample, float] | None = None
        self._unfiled: tuple[float, BattleSample, dict[str, int]] | None = None
        self._phase: int | None = None  # the phase in progress as of the last read (0 your phase)
        # The read the outlook was last worked out from and the phase it's for, until someone acts (_follow_orders).
        self._outlook_from: tuple[BattleSample, int] | None = None

    def resume(self, battle: Battle) -> None:
        """Carry on with a battle saved before the tracker restarted (see storage.BattleStore.load_active)."""
        self.battle, self._last, self._outlook_from = battle, None, None
        self._reset_history()
        self._presence_seen = set(battle.map_presence) | {f"e:{slot}" for slot in battle.enemy_stats}
        # Keep when each action happened and where time was turned back to: the history is read afresh.
        for e in battle.log:
            if e.step is None:
                continue
            if e.kind == "pulse":
                self._pulse_marks.append((e.step, e.t))
            else:
                self._resumed_times[e.step] = min(e.t, self._resumed_times.get(e.step, e.t))

    def reopen(self, battle: Battle, at: datetime | None = None) -> None:
        """Carry on with a battle filed as over that the game went back to: quit with a bookmark, then resumed
        (see continues). The time away isn't counted."""
        at = at or now()
        if battle.ended_at is not None:
            battle.away_s += max(0.0, (at - battle.ended_at).total_seconds())
        battle.ended_at = None
        battle.events = [e for e in battle.events if e.kind != "end"]
        self.resume(battle)

    @property
    def active(self) -> bool:
        return self.battle is not None

    def update(self, sample: BattleSample, run_id: str, at: datetime | None = None) -> tuple[bool, Battle | None]:
        """Feed one sample. Returns (changed, finished battle or None). An empty sample ends the battle."""
        at = at or now()
        if not sample.army:
            return (self.battle is not None), self.end(at)
        if (
            self.battle is None
            or self.battle.run_id != run_id
            or (sample.key and self.battle.key and sample.key != self.battle.key)
            or self._restarted(sample)
        ):
            finished = self.end(at) if self.battle else None
            self._pulse_screen = False
            self._start(sample, run_id, at)
            self._note_trend(at)
            return True, finished
        if sample.turn == 0 and self.battle.turn:
            # The Divine Pulse screen: the map shows earlier moments while the player scrolls. Wait until it
            # closes, then compare with how things were before it opened.
            self._pulse_screen = True
            return False, None
        if self._last is None:  # resumed: take this sample as the baseline for actions
            self._last = sample
        moved = self.frame.set_cursor(self.battle, sample)
        moved = self.frame.set_danger(self.battle, sample) or moved
        changed = self._step(sample, at)
        if changed:
            self._note_trend(at)
        return changed or moved, None

    def _restarted(self, sample: BattleSample) -> bool:
        """The same map started over (the chapter restarted, a save loaded) rather than time turned back: the
        game's history is back to its first entry, "Fight!", without the Divine Pulse screen or a charge spent.
        Its battle key stays the same, so this is the only sign of it. (Charges not read: taken as a Divine Pulse.)"""
        battle = self.battle
        if battle is None or len(self._history) < 2 or not sample.history or len(sample.history) > 1:
            return False
        if self._pulse_screen or sample.turn == 0:
            return False
        before, after = battle.divine_pulse_charges, sample.divine_pulse_charges
        return before is not None and after is not None and after >= before

    def _note_trend(self, at: datetime) -> None:
        battle = self.battle
        assert battle is not None

        def share(hp: int | None, max_hp: int | None) -> float | None:
            return round(hp / max_hp, 3) if hp is not None and max_hp else None

        point = TrendPoint(
            t=round(battle.seconds(at), 1),
            chance=outlook(battle)["chance"],
            army_hp=share(battle.army_hp, battle.army_max_hp),
            enemy_hp=share(battle.enemy_hp, battle.enemy_max_hp),
        )
        last = battle.trend[-1] if battle.trend else None
        if last is None or (last.chance, last.army_hp, last.enemy_hp) != (point.chance, point.army_hp, point.enemy_hp):
            battle.trend.append(point)

    def end(self, at: datetime | None = None) -> Battle | None:
        if self.battle is not None and self._settle_unfiled():
            self._order_growth()
        battle, self.battle, self._last = self.battle, None, None
        self._reset_history()
        if battle is None:
            return None
        at = at or now()
        battle.ended_at = at
        battle.events.append(BattleEvent(t=battle.seconds(at), kind="end", text="Battle over"))
        return battle

    # Internals

    def _start(self, sample: BattleSample, run_id: str, at: datetime) -> None:
        units = [
            BattleUnitStats(
                key=a.key,
                name=a.name,
                class_name=a.class_name,
                start_level=a.level,
                level=a.level,
                start=dict(a.values),
                now=dict(a.values),
                adjutant_of=a.adjutant_of,
                guest=a.guest,
                **_battalion_fields(a),
            )
            for a in sample.army
        ]
        self.battle = battle = Battle(
            id=at.strftime("%Y%m%d-%H%M%S"), run_id=run_id, key=sample.key, started_at=at, units=units, roster_snapshot_pending=True
        )
        self.frame.set_enemies(battle, sample)
        self.battle.enemies_start = self.battle.enemies_now
        names = ", ".join(a.name for a in sample.army)
        enemies = f"; {self.battle.enemies_now} {'enemy' if self.battle.enemies_now == 1 else 'enemies'} on the map" if sample.enemies else ""
        self.battle.events.append(
            BattleEvent(t=0, kind="start", text=f"Battle started with {len(units)} {'unit' if len(units) == 1 else 'units'} ({names}){enemies}")
        )
        for unit, a in zip(units, sample.army):
            self.frame.set_resources(unit, a)
        self.frame.set_power(battle, sample)
        self.frame.set_scenario(battle, sample)
        self.frame.set_quest(battle, sample)
        self.frame.set_located(battle, sample)
        self.frame.set_terrain(battle, sample)
        self.frame.set_cursor(battle, sample)
        self.frame.set_danger(battle, sample)
        if sample.turn:  # 0 on the Divine Pulse screen
            battle.turn = sample.turn
        battle.divine_pulse_charges = sample.divine_pulse_charges
        self._label_enemies(sample)
        self._track_enemies(sample)
        self._note_origins(sample)
        if sample.history:
            self._apply_history(sample, 0, rewound=False)
            self._track_presence(sample)
        self._phase = self._phase_now()
        self._evaluate_outlook(sample, self._phase)
        self._last = sample

    def _step(self, sample: BattleSample, at: datetime) -> bool:
        battle = self.battle
        assert battle is not None
        t = battle.seconds(at)
        changed = self.frame.set_terrain(battle, sample)
        changed = self.frame.set_scenario(battle, sample) or changed
        changed = self.frame.set_quest(battle, sample) or changed
        by_key = {u.key: u for u in battle.units}
        previous = {a.key: a for a in self._last.army} if self._last else {}
        seen = set()
        # Back from the Divine Pulse screen with anything different: time was turned back.
        went_back = self._pulse_screen and self._differs(self._last, sample)
        self._pulse_screen = False
        stats_undone = False
        for a in sample.army:
            before = previous.get(a.key)
            if before is not None and by_key.get(a.key) is not None:
                if self.frame.count_actions(by_key[a.key], before, a):
                    went_back = True
                    changed = True
                elif (before.items, before.spells) != (a.items, a.spells):
                    changed = True
            seen.add(a.key)
            unit = by_key.get(a.key)
            if unit is None:  # joined mid-battle (reinforcement or a late deployment)
                unit = BattleUnitStats(
                    key=a.key,
                    name=a.name,
                    class_name=a.class_name,
                    start_level=a.level,
                    level=a.level,
                    start=dict(a.values),
                    now=dict(a.values),
                    adjutant_of=a.adjutant_of,
                    guest=a.guest,
                    **_battalion_fields(a),
                )
                battle.units.append(unit)
                battle.events.append(BattleEvent(t=t, kind="joined", unit=a.key, text=f"{a.name} joined the battle"))
                self.frame.set_resources(unit, a)
                changed = True
                continue
            if not unit.on_map:
                unit.on_map = True
                changed = True
            if unit.guest != a.guest:  # joined your army (or left it) during the battle
                unit.guest = a.guest
                changed = True
            if unit.adjutant_of != a.adjutant_of:
                unit.adjutant_of = a.adjutant_of
                changed = True
            if a.battalion is not None:
                fields = _battalion_fields(a)
                if any(getattr(unit, k) != v for k, v in fields.items()):
                    for k, v in fields.items():
                        setattr(unit, k, v)
                    changed = True
            if a.rattled is not None and unit.rattled != a.rattled:
                unit.rattled = a.rattled
                changed = True
            if self.frame.set_resources(unit, a):
                changed = True
            if (a.level, a.values) == (unit.level, unit.now):
                continue
            if self._grow(unit, a, t, history=bool(sample.history)):
                went_back = stats_undone = True  # undone: Divine Pulse
            changed = True
        for unit in battle.units:
            if unit.on_map and unit.key not in seen:
                unit.on_map = False
                battle.events.append(BattleEvent(t=t, kind="left", unit=unit.key, text=f"{unit.name} left the battle"))
                changed = True
        went_back = self._step_globals(sample, t) or went_back
        if went_back:
            battle.divine_pulses += 1
            # (With the game's history, its log already has a line for it, at the moment time went back to.)
            if not sample.history:
                text = "Turned back time with Divine Pulse" + (
                    ": a level-up or stat gain was undone." if stats_undone else "."
                )
                battle.events.append(BattleEvent(t=t, kind="divine_pulse", text=text))
            changed = True
        before = battle.enemies_now
        self.frame.set_enemies(battle, sample)
        if battle.enemies_now != before:
            word = "fewer" if battle.enemies_now < before else "more"
            battle.events.append(
                BattleEvent(
                    t=t,
                    kind="enemies",
                    text=f"{abs(before - battle.enemies_now)} {word} {'enemy' if abs(before - battle.enemies_now) == 1 else 'enemies'} on the map ({battle.enemies_now} now)",
                )
            )
            changed = True
        self.frame.set_power(battle, sample)
        if self.frame.set_located(battle, sample):
            changed = True
        self._label_enemies(sample)
        if self._track_enemies(sample):
            changed = True
        if sample.history:
            if self._apply_history(sample, t, went_back):
                changed = True
            if self._track_presence(sample):
                changed = True
            self._watch_unfiled(sample, t)
        elif self.estimate_fights and not went_back and self._last is not None and self._pair(self._last, sample, t):
            changed = True
        if self._order_growth():
            changed = True
        self._note_origins(sample)  # (after pairing: fights in a read that starts a turn belong to the turn before)
        self._note_phase(
            self._last, sample
        )  # (after pairing too: fights in the read where it began may be your units')
        # The outlook is worked out at the start of the battle and when your phase ends (from the last read of it,
        # before the other armies move), and holds in between.
        phase = self._phase_now()
        if went_back:
            changed = self._evaluate_outlook(sample, phase) or changed
        elif self._phase == 0 and phase != 0:
            changed = self._evaluate_outlook(self._last or sample, phase) or changed
            changed = self._follow_orders(sample, phase) or changed
        else:
            changed = self._follow_orders(sample, phase) or changed
        self._phase = phase
        self._last = sample
        return changed

    def _grow(self, unit: BattleUnitStats, a: ArmySample, t: float, history: bool) -> bool:
        """Log a unit's level-up or stat gains and take its new values. Returns True if they went down instead,
        which only a Divine Pulse does."""
        battle = self.battle
        assert battle is not None
        diff = {k: a.values[k] - unit.now.get(k, 0) for k in VALUE_KEYS if a.values.get(k, 0) != unit.now.get(k, 0)}
        if a.class_name and unit.class_name and a.class_name != unit.class_name and a.level == unit.level:
            # Another class (a mounted unit's read without its mount, say): its boosts moved the values. Not growth.
            for k, v in diff.items():
                unit.start[k] = unit.start.get(k, 0) + v
            unit.now, unit.class_name = dict(a.values), a.class_name
            return False
        undone = a.level < unit.level or any(v < 0 for v in diff.values())
        if undone:
            # Without the game's history there is no branch to move the undone growth to (_branch_off): take it off
            # the log.
            if not history:
                self._undo_growth(unit, a)
            if a.level < unit.level or any(v < 0 for k, v in diff.items() if k != "mv"):
                unit.assumed_level_ups = 0
        elif a.level > unit.level:
            levels = a.level - unit.level
            # Gains already logged as a level-up from stats alone were this level-up: name the level on that line.
            assumed = min(levels, unit.assumed_level_ups)
            unit.assumed_level_ups -= assumed
            previous = next(
                (e for e in reversed(battle.events) if e.unit == a.key and e.kind == "level_up" and e.level is None),
                None,
            )
            if assumed and previous is not None:
                previous.level = unit.level + 1
                previous.gains = {
                    k: previous.gains.get(k, 0) + diff.get(k, 0)
                    for k in VALUE_KEYS
                    if previous.gains.get(k, 0) + diff.get(k, 0)
                }
                previous.text = f"{a.name} reached level {previous.level} ({_plus_text(previous.gains)})"
                diff = {}
            if levels > assumed:
                text = f"{a.name} reached level {a.level} ({_plus_text(diff)})"
                battle.events.append(
                    BattleEvent(t=t, kind="level_up", unit=a.key, gains=diff, level=a.level, text=text)
                )
        elif _looks_like_level_up(diff):
            # +1 in one or more stats and nothing else is what a level-up gives (stat boosters give +2): counted as
            # one until the level goes up too.
            unit.assumed_level_ups += 1
            battle.events.append(
                BattleEvent(
                    t=t, kind="level_up", unit=a.key, gains=diff, text=f"{a.name} leveled up ({_plus_text(diff)})"
                )
            )
        elif diff:
            battle.events.append(
                BattleEvent(t=t, kind="stat_up", unit=a.key, gains=diff, text=f"{a.name}: {_gain_text(diff)}")
            )
        unit.level, unit.now, unit.class_name = a.level, dict(a.values), a.class_name or unit.class_name
        return undone

    def _undo_growth(self, unit: BattleUnitStats, a: ArmySample) -> None:
        """Take the unit's level-ups and stat gains that a Divine Pulse undid off the log, newest first, until its
        values are back where they are now."""
        battle = self.battle
        assert battle is not None
        values, level = dict(unit.now), unit.level
        for e in reversed(list(battle.events)):
            if level <= a.level and all(values.get(k, 0) <= a.values.get(k, 0) for k in VALUE_KEYS):
                break
            if e.unit != unit.key or e.kind not in ("level_up", "stat_up"):
                continue
            battle.events.remove(e)
            for k, v in e.gains.items():
                values[k] = values.get(k, 0) - v
            if e.kind == "level_up" and e.level is not None:
                level = e.level - 1

    def _step_globals(self, sample: BattleSample, t: float) -> bool:
        """The turn and Divine Pulse charges. Returns True if they show time was turned back (the turn went down or
        a charge was spent)."""
        battle = self.battle
        assert battle is not None
        went_back = False
        if sample.turn:  # 0 on the Divine Pulse screen: not a turn
            if battle.turn is not None and sample.turn < battle.turn:
                went_back = True
            elif battle.turn is not None and sample.turn > battle.turn:
                battle.events.append(BattleEvent(t=t, kind="turn", text=f"Turn {sample.turn}"))
            battle.turn = sample.turn
        if sample.divine_pulse_charges is not None:
            before = battle.divine_pulse_charges
            if before is not None and sample.divine_pulse_charges < before:
                went_back = True
            battle.divine_pulse_charges = sample.divine_pulse_charges
        return went_back

    # Fights worked out without the history

    def _work_out(self, last: BattleSample, sample: BattleSample):
        if not last.units or not sample.units:
            return None

        return self.support.pair_fights(
            _with_guests(last),
            _with_guests(sample),
            budget=PAIRING_BUDGET_S,
            origins=self._origins,
            enemy_phase=self._enemy_phase,
            terrain=self.battle.terrain if self.battle else None,
        )

    def _note_phase(self, last: BattleSample | None, sample: BattleSample) -> None:
        if last is None or (sample.turn and sample.turn != last.turn):
            self._enemy_phase = False
        elif last.units and sample.units and self.support.enemy_phase_began(_with_guests(last), _with_guests(sample)):
            self._enemy_phase = True

    def _note_origins(self, sample: BattleSample) -> None:
        if sample.turn and sample.turn != self._origins_turn and sample.units:
            self._origins = {u.slot: (u.x, u.y) for u in sample.units if u.x is not None and u.y is not None}
            self._origins_turn = sample.turn

    def _pair(self, last: BattleSample, sample: BattleSample, t: float) -> bool:
        """Work out the fights since the last read from HP and counter changes (gamemem/pairing.py), when the game's
        history can't be read, and add them to the stats and the log. Returns whether anything was added."""
        result = self._work_out(last, sample)
        if result is None or not result.fights:
            return False
        battle = self.battle
        assert battle is not None
        units = {u.key: u for u in battle.units}
        slots = {**last.army_slots, **sample.army_slots}

        def name(slot: int) -> str:
            if slot in slots:
                unit = units.get(slots[slot])
                return unit.name if unit else "A unit"
            return battle.enemy_labels.get(slot) or "A unit"

        def credit(slot: int, dealt: int, taken: int) -> None:
            stats = units.get(slots[slot]) if slot in slots else battle.enemy_stats.get(slot)
            if stats is None:
                return
            stats.damage_dealt = (stats.damage_dealt or 0) + dealt
            stats.damage_taken = (stats.damage_taken or 0) + taken

        turn = sample.turn or battle.turn or 0

        def uid(slot: int | None) -> str | None:
            return None if slot is None else f"a:{slots[slot]}" if slot in slots else f"e:{slot}"

        for f in result.fights:
            credit(f.attacker, f.defender_lost, f.attacker_lost)
            credit(f.defender, f.attacker_lost, f.defender_lost)
            sure = f.confidence if result.exact else min(f.confidence, APPROXIMATE_CONFIDENCE)
            a_key, d_key = slots.get(f.attacker), slots.get(f.defender)
            target = d_key or name(f.defender)
            text = f"{name(f.attacker)}'s attack dealt {f.defender_lost} damage to {name(f.defender)}."
            if f.attacker_lost:
                text += f" {name(f.defender)} hit back for {f.attacker_lost}."
            phase = 0 if f.attacker in slots else 1  # your units start fights on the player phase, the others on theirs
            battle.log.append(
                LogEntry(
                    t=round(t, 1),
                    turn=turn,
                    kind="attack",
                    text=text,
                    unit=a_key,
                    target=target,
                    confidence=round(sure, 2),
                    actor_id=uid(f.attacker),
                    target_id=uid(f.defender),
                    dealt=f.defender_lost,
                    taken=f.attacker_lost,
                    phase=phase,
                )
            )
            if f.defeated is not None:
                winner = f.attacker if f.defeated == f.defender else f.defender
                if f.defeated in slots:
                    battle.log.append(
                        LogEntry(
                            t=round(t, 1),
                            turn=turn,
                            kind="fell",
                            text=f"{name(f.defeated)} fell.",
                            unit=slots[f.defeated],
                            confidence=round(sure, 2),
                            actor_id=uid(f.defeated),
                            target_id=uid(winner),
                            phase=phase,
                        )
                    )
                else:
                    stats = battle.enemy_stats.get(f.defeated)
                    if stats is not None:
                        stats.defeated_by = name(winner)
                    battle.log.append(
                        LogEntry(
                            t=round(t, 1),
                            turn=turn,
                            kind="defeat",
                            text=f"{name(winner)} killed {name(f.defeated)}.",
                            unit=slots.get(winner),
                            target=name(f.defeated),
                            confidence=round(sure, 2),
                            actor_id=uid(winner),
                            target_id=uid(f.defeated),
                            phase=phase,
                        )
                    )
        return True

    def _phase_now(self) -> int:
        """The phase in progress: from the game's history when it has phases, else as worked out from the reads."""
        battle = self.battle
        assert battle is not None
        phase, _ = turn_phase(battle)
        if phase is None:
            return 1 if self._enemy_phase else 0
        return phase

    def _evaluate_outlook(self, sample: BattleSample, phase: int) -> bool:
        """Work out the outlook (Battle.outlook_at) from where everyone stands in `sample`: what the other armies could
        do to each of your units before your next turn (Battle.threats), all of them still to act. Only at the start
        of the battle, when your phase ends and after a Divine Pulse (and again when orders change before anyone
        acts: _follow_orders): it holds in between. Returns whether it changed."""
        battle = self.battle
        assert battle is not None
        self._outlook_from = (sample, phase)
        if sample.units:
            # Units in the fog of war threaten no one as far as the player can tell: they aren't there for the outlook.
            seen = [u for u in sample.units if u.slot not in sample.fogged]
            found = self.support.threats(seen, battle.terrain, frozenset())
            battle.threats = {
                sample.army_slots[slot]: UnitThreat(
                    attackers=[f"e:{a}" for a in attackers], max_damage=most, expected=expected, death=death
                )
                for slot, (attackers, most, expected, death) in found.items()
                if slot in sample.army_slots
            }
        before = battle.outlook_at
        battle.outlook_at = None
        battle.outlook_at = outlook(battle)
        return battle.outlook_at != before

    def _follow_orders(self, sample: BattleSample, phase: int) -> bool:
        """Work the outlook out again if the game has given other units new orders (a boss set off) since it was worked
        out and before anyone acts. Map scripts do so as a phase begins: seen live 9 s into an enemy phase, after the
        script's conversation and before the first enemy moved. Everyone stays where they stood. Returns whether it
        changed."""
        if self._outlook_from is None:
            return False
        base, worked_out_for = self._outlook_from
        now = {u.slot: u for u in sample.units}
        if phase != worked_out_for or any(_acted_since(u, now[u.slot], phase) for u in base.units if u.slot in now):
            self._outlook_from = None
            return False
        units = tuple(
            replace(u, order=now[u.slot].order) if u.team != 0 and u.slot in now and now[u.slot].character == u.character else u
            for u in base.units
        )
        return units != base.units and self._evaluate_outlook(replace(base, units=units), phase)

    def _off_history(self, sample: BattleSample) -> dict[str, int] | None:
        """The units whose HP in this read isn't what the game's history last left it at (uid -> HP now). None when
        there is nothing to compare."""
        if not sample.units or not self._history_hp:
            return None
        off = {}
        for u in sample.units:
            if u.hp is None or u.off_map:
                continue
            uid = f"a:{sample.army_slots[u.slot]}" if u.slot in sample.army_slots else f"e:{u.slot}"
            filed = self._history_hp.get(uid)
            if filed is not None and filed != u.hp:
                off[uid] = u.hp
        return off

    def _watch_unfiled(self, sample: BattleSample, t: float) -> None:
        """Note HP changes the game's history doesn't account for. They're usually an entry still to come (HP
        changes a moment before the game files the action), so nothing is logged now: see _settle_unfiled."""
        off = self._off_history(sample)
        if off is None:
            return
        if not off:
            self._filed, self._unfiled = (sample, t), None
        elif self._unfiled is None:
            self._unfiled = (t, sample, off)
        elif off != self._unfiled[2]:
            self._unfiled = (self._unfiled[0], sample, off)

    def _settle_unfiled(self) -> bool:
        """The battle is over with HP changes the game's history never accounted for: the game files no entry for
        the action that wins the map (seen in A Skirmish at Dawn: Claude's attack that defeated Kostas). Work that
        fight out from the reads before and after it (as when the history can't be read) and log it when it
        happened, before anything later. Returns whether anything was added."""
        battle = self.battle
        assert battle is not None
        filed, unfiled = self._filed, self._unfiled
        self._filed = self._unfiled = None
        if not self.estimate_fights or filed is None or unfiled is None:
            return False
        before, since = filed
        # The reads matched the newest entry once it was in: else they never matched (something the history and the
        # pool disagree on for good), and the last read that did is no fair "before".
        if self._history_times and since < self._history_times[-1]:
            return False
        at, after, _ = unfiled
        count = len(battle.log)
        if not self._pair(before, after, at):
            return False
        added = battle.log[count:]
        del battle.log[count:]
        where = next((i for i, e in enumerate(battle.log) if e.t > added[0].t), len(battle.log))
        battle.log[where:where] = added
        # A step for each fight on the replay's map, where the game would have filed it next: who moved where and
        # the HP they were left with. Its lines point to it, as a history entry's do.
        keys = {f"a:{key}": slot for slot, key in after.army_slots.items()}
        placed = {u.slot: u for u in after.units if u.x is not None and u.y is not None and u.hp is not None}
        step = None
        for e in added:
            if e.kind == "attack":
                step = len(battle.map_steps)
                units = {}
                for uid in (e.actor_id, e.target_id):
                    slot = keys.get(uid) if uid and uid.startswith("a:") else int(uid[2:]) if uid else None
                    u = placed.get(slot) if slot is not None else None
                    if u is not None:
                        units[uid] = (u.x, u.y, max(0, u.hp))
                battle.map_steps.append(
                    MapStep(step=step, turn=e.turn or battle.turn or 0, phase=e.phase or 0, actor=e.actor_id, target=e.target_id, units=units)
                )
            e.step = step
        # The history's counts of fights and defeats (see ReplayBuilder.replay) don't have it either.
        units = {f"a:{u.key}": u for u in battle.units}
        for e in added:
            sides = {e.actor_id, e.target_id} if e.kind == "attack" else {e.actor_id} if e.kind == "defeat" else set()
            for uid in sides - {None}:
                stats = units.get(uid) if uid.startswith("a:") else battle.enemy_stats.get(int(uid[2:]))
                if stats is None:
                    continue
                if e.kind == "attack":
                    stats.combats = (stats.combats or 0) + 1
                else:
                    stats.defeats = (stats.defeats or 0) + 1
        return True

    def _order_growth(self) -> bool:
        """A level-up shows on screen before the game files the action that earned it (its entry comes once the
        level-up screen closes, and an action worked out from HP changes once its HP shows), so it would read as
        happening before that action. Move it to when the action was logged, if the next actions logged involve the
        unit. Returns whether any moved."""
        battle = self.battle
        assert battle is not None
        moved = False
        for ev in battle.events:
            if ev.kind != "level_up" or ev.unit is None:
                continue
            nxt = min((e.t for e in battle.log if e.t >= ev.t and e.kind != "pulse"), default=None)
            if nxt is None or nxt == ev.t:
                continue
            uid = f"a:{ev.unit}"
            # Logged in the same read as the level-up (log times are rounded to 0.1 s): already in order.
            if any(abs(e.t - ev.t) <= 0.05 and uid in (e.actor_id, e.target_id) for e in battle.log):
                continue
            for e in battle.log:
                if e.t != nxt or e.kind == "pulse":
                    continue
                if e.kind == "phase":  # a new phase began first: not the action that earned it
                    break
                if uid in (e.actor_id, e.target_id):
                    ev.t, moved = nxt, True
                    break
        if moved:
            battle.events.sort(key=lambda e: e.t)
        return moved

    def _track_enemies(self, sample: BattleSample) -> bool:
        """Per-unit stats for the other units on the map (Battle.enemy_stats), as this read shows them: who each
        one is, where, its HP, and whether it's on the map at all. Damage and moves come from the game's history
        (ReplayBuilder.replay). Returns whether anything shown on the map changed."""
        battle = self.battle
        assert battle is not None

        def shown(stats: EnemyStats) -> tuple:
            return (
                stats.label,
                stats.name,
                stats.class_name,
                stats.level,
                stats.max_hp,
                stats.hp,
                stats.on_map,
                stats.left,
                stats.fogged,
                stats.x,
                stats.y,
                stats.weapon,
                stats.movement,
                stats.class_id,
                stats.female,
                stats.side,
                stats.character,
                stats.person_id,
                stats.allegiance,
                stats.inventory,
            )

        before = {slot: shown(stats) for slot, stats in battle.enemy_stats.items()}
        read = set()
        for e in sample.enemies:
            if e.slot < 0:
                continue
            read.add(e.slot)
            stats = battle.enemy_stats.get(e.slot)
            if stats is None:
                stats = EnemyStats(slot=e.slot, label=battle.enemy_labels.get(e.slot, e.class_name or "Unit"))
                battle.enemy_stats[e.slot] = stats
            stats.name, stats.class_name, stats.level, stats.max_hp, stats.hp = (
                e.name,
                e.class_name,
                e.level,
                e.max_hp,
                e.hp,
            )
            stats.on_map, stats.left = e.alive, False
            stats.fogged = e.slot in sample.fogged
            if e.weapon:
                stats.weapon = e.weapon
            stats.movement = e.movement
            if e.items or e.spells:
                stats.inventory = self.support.inventory(
                    e.items,
                    e.spells,
                    e.spell_ids,
                    equipped_item_id=e.equipped_item_id if e.equipped_weapon else None,
                    equipped_accessory_id=next((item for item, _ in e.items if item in EQUIPMENT), None),
                )
                stats.accessory = next((item.name for item in stats.inventory if item.kind == "equipment"), None)
            stats.class_id, stats.female, stats.side, stats.character = e.class_id, e.female, e.side, e.character
            stats.person_id = e.person_id
            # Read afresh every time: a reveal changes whose side a unit is on (Chapter 11), and the page follows it.
            if e.allegiance is not None:
                stats.allegiance = e.allegiance
            if e.x is not None and e.y is not None:
                stats.x, stats.y = e.x, e.y
            if e.combats is not None:
                stats.combats = e.combats
            if e.victories is not None:
                stats.defeats = e.victories
        # Not on the map in this read: taken off it (or gone from memory). A defeated unit stays where it fell. (No
        # units read at all: the battle pool couldn't be read this time, which says nothing about who is on the map.)
        for slot, stats in battle.enemy_stats.items():
            if sample.units and slot not in read and not (stats.hp is not None and stats.hp <= 0):
                stats.on_map, stats.left, stats.fogged = False, True, False
        return {slot: shown(stats) for slot, stats in battle.enemy_stats.items()} != before

    @staticmethod
    def _differs(a: BattleSample | None, b: BattleSample) -> bool:
        """Whether anything a Divine Pulse would change differs between two samples."""
        if a is None:
            return False

        def army(s: BattleSample) -> dict:
            return {u.key: (u.level, u.values, u.items, u.spells, u.hp, u.x, u.y) for u in s.army}

        def others(s: BattleSample) -> dict:
            return {e.slot: (e.hp, e.x, e.y) for e in s.enemies}

        return army(a) != army(b) or others(a) != others(b)

    # Action log

    def _label_enemies(self, sample: BattleSample) -> None:
        """Name new other units "<name or class> <n>", numbered per name in pool order; a character of their own
        (Jeralt, Solon) by their name alone."""
        battle = self.battle
        assert battle is not None

        def fits(label: str, e: EnemySample) -> bool:
            if e.character is not None and e.name:
                return label == e.name
            return label.rpartition(" ")[0] == (e.name or e.class_name or "Unit")

        # A unit whose label no longer matches its name (the names were corrected since the battle started): number
        # them all again.
        if any(not fits(battle.enemy_labels[e.slot], e) for e in sample.enemies if e.slot in battle.enemy_labels):
            battle.enemy_labels = {}
        counts: dict[str, int] = {}
        for label in battle.enemy_labels.values():
            name, _, number = label.rpartition(" ")
            if number.isdigit():
                counts[name] = max(counts.get(name, 0), int(number))
        for e in sorted(sample.enemies, key=lambda e: e.slot):
            if e.slot >= 0 and e.slot not in battle.enemy_labels:
                if e.character is not None and e.name:
                    battle.enemy_labels[e.slot] = e.name
                    continue
                name = e.name or e.class_name or "Unit"
                counts[name] = counts.get(name, 0) + 1
                battle.enemy_labels[e.slot] = f"{name} {counts[name]}"
        names = {e.slot: e.name for e in sample.enemies}
        for slot, stats in battle.enemy_stats.items():
            stats.label = battle.enemy_labels.get(slot, stats.label)
            stats.name = names.get(slot, stats.name)

    # The game's own history

    def _apply_history(self, sample: BattleSample, t: float, rewound: bool) -> bool:
        """Rebuild the action log and the damage, healing and movement stats from the game's history, which covers
        the whole battle whenever the tracker started. `rewound`: this sample shows time was turned back. Returns
        whether anything changed."""
        battle = self.battle
        assert battle is not None
        steps = sample.history
        keep = 0
        for old, new in zip(self._history, steps):
            # The units an entry lists depend on who is on the map now (scanner.history_steps leaves out the units
            # off it), so a unit leaving or joining changes even "Fight!": only what happened tells a rewind.
            if replace(old, units=()) != replace(new, units=()):
                break
            keep += 1
        # A Divine Pulse cuts the list back to the moment chosen. (The newest entry may still be filled in, so
        # only an older one going away counts on its own.)
        if self._history and (rewound or keep < len(self._history) - 1):
            self._branch_off(keep, t)
            self._pulse_marks = [(pos, at) for pos, at in self._pulse_marks if pos <= keep] + [(keep, t)]
        self._history_times = self._history_times[:keep] + [
            self._resumed_times.get(i, t) for i in range(keep, len(steps))
        ]
        self._resumed_times = {}
        self._history = steps

        def snapshot() -> tuple:
            return (
                [(e.kind, e.text) for e in battle.log],
                [(u.damage_dealt, u.damage_taken, u.healed, u.healing_given, u.tiles_moved) for u in battle.units],
                len(battle.map_steps),
                battle.map_steps[-1] if battle.map_steps else None,
            )

        before = snapshot()
        self._history_hp = self.frame.replay(battle, sample, self._history, self._history_times, self._pulse_marks)
        return snapshot() != before

    def _track_presence(self, sample: BattleSample) -> bool:
        """Note other units coming onto the map or leaving it without being defeated (Battle.map_presence), against
        the game's history. Returns whether anything changed."""
        battle = self.battle
        assert battle is not None
        if not battle.map_steps:
            return False
        # A change seen now shows from the next step: the game adds an entry only once the next action starts.
        at = len(battle.map_steps)
        changed = False
        # Time turned back: forget what was seen after the moment it went back to.
        for uid, marks in list(battle.map_presence.items()):
            kept = [m for m in marks if m[0] <= at]
            if kept != marks:
                changed = True
                if kept:
                    battle.map_presence[uid] = kept
                else:
                    del battle.map_presence[uid]
        on = {f"e:{u.slot}" for u in sample.units if not u.army and u.slot >= 0}
        # (A unit seen before that this read doesn't have at all is off the map too.)
        for uid in sorted(on | sample.hidden | (self._presence_seen if sample.units else set())):
            # A unit in the fog of war is left out of the replay as if off the map, for as long as it can't be seen.
            visible = uid in on and uid not in sample.hidden and int(uid[2:]) not in sample.fogged
            marks = battle.map_presence.get(uid, [])
            if uid not in self._presence_seen:
                self._presence_seen.add(uid)
                if not visible and not marks:
                    # Off the map when first seen: a reinforcement still to come (or a unit gone before the tracker
                    # started following the battle).
                    battle.map_presence[uid] = [(0, False)]
                    changed = True
                continue
            if visible == (marks[-1][1] if marks else True):
                continue
            stats = battle.enemy_stats.get(int(uid[2:]))
            if not visible and stats is not None and stats.hp == 0:
                continue  # defeated, not taken off the map: the replay shows it fall
            if marks and marks[-1][0] == at:
                marks.pop()
            else:
                marks.append((at, visible))
            if marks:
                battle.map_presence[uid] = marks
            else:
                battle.map_presence.pop(uid, None)
            changed = True
        return changed

    # What a unit leaving, joining or growing looked like in a timeline that was undone: these go with its branch.
    BRANCH_EVENTS = ("left", "joined", "level_up", "stat_up", "enemies")

    def _branch_off(self, keep: int, t: float) -> None:
        """Time was turned back to history position `keep`: keep what happened after it as a branch (Branch)."""
        battle = self.battle
        assert battle is not None
        undone = [e for e in battle.log if e.step is not None and e.step >= keep and e.kind != "pulse"]
        # An action's entry shows up only when the next action starts, so what was seen from the moment entry
        # keep - 1 showed up (a level-up in action `keep`, say) was undone too.
        since = (self._history_times[keep - 1] if keep <= len(self._history_times) else t) if keep else 0.0
        moved = [e for e in battle.events if e.t >= since and e.kind in self.BRANCH_EVENTS]
        if not undone and not moved and len(battle.map_steps) <= keep:
            return
        battle.events = [e for e in battle.events if not (e.t >= since and e.kind in self.BRANCH_EVENTS)]
        branch = Branch(
            id=max((b.id for b in battle.branches), default=0) + 1,
            fork=keep,
            turn=self._history[keep].turn if keep < len(self._history) else None,
            at=round(t, 1),
            log=undone,
            events=moved,
            map_steps=[step.model_copy(deep=True) for step in battle.map_steps],
            map_presence={uid: list(marks) for uid, marks in battle.map_presence.items()},
        )
        # Branches that split off the standing timeline after this point split off the one being undone now.
        for b in battle.branches:
            if b.parent == 0 and b.fork > keep:
                b.parent = branch.id
        battle.branches.append(branch)
