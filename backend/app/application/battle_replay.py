"""The battle's replay frame: the game's history turned into the log, the replay's map steps and each unit's totals,
and the map, terrain, cursor, danger zones and resources filled in from each read."""

from __future__ import annotations

from ..domain.battle import (
    STEP_WAIT,
    STEP_ATTACK,
    STEP_DEFEAT,
    STEP_SPELL,
    STEP_ITEM,
    UsageKind,
    Usage,
    BattleUnitStats,
    LogKind,
    LogEntry,
    MAP_SIZE,
    MapStep,
    Battle,
    ArmySample,
    StepUnit,
    RALLY_ABILITIES,
    SUPPORT_SPELLS,
    PHASES,
    HistoryStep,
    used_in_step,
    BattleSample,
    WEAPONS,
    CONSUMABLES,
    uses_by_item,
    uses_spent,
    power,
)
from ..domain.units import byleth_look
from .battle_support import BattleSupport


# The monsters' class IDs (data/classes.json of an import), the only units with several HP bars: Black Beast to King of
# Wings, Umbral Beast and Guardian Golem.
MONSTER_CLASSES = frozenset({*range(60, 84), 88, 92})


def note_extent(battle: Battle, positions) -> None:
    """Grow the map's known size (Battle.map_w / map_h) to cover these (x, y) positions."""
    for x, y in positions:
        if x is None or y is None or not (0 <= x < MAP_SIZE and 0 <= y < MAP_SIZE):
            continue  # (not placed on the map, or not a position)
        battle.map_w = max(battle.map_w or 0, x + 1)
        battle.map_h = max(battle.map_h or 0, y + 1)


class _ReplayPass:
    """One pass over the game's history: the log, the map steps and the totals it adds up as it goes."""

    def __init__(self, support: BattleSupport, battle: Battle, sample: BattleSample) -> None:
        self.support, self.battle, self.sample = support, battle, sample
        self.unit_names = {f"a:{u.key}": u.name for u in battle.units}
        self.weapons = {f"a:{u.key}": u.weapon for u in battle.units}
        self.state: dict[str, StepUnit] = {}
        self.dealt: dict[str, int] = {}
        self.taken: dict[str, int] = {}
        self.healed: dict[str, int] = {}
        self.given: dict[str, int] = {}
        self.tiles: dict[str, int] = {}
        self.fought: dict[str, int] = {}
        self.killed_by: dict[str, str | None] = {}  # other units defeated -> who did it
        self.fell_to: dict[str, str | None] = {}  # your units that fell -> who did it
        self.usage: dict[str, dict[tuple[UsageKind, int], Usage]] = {}
        self.log: list[LogEntry] = []
        self.map_steps: list[MapStep] = []
        self.step_index: int | None = None

    def name(self, uid: str | None) -> str:
        if uid is None:
            return "A unit"
        if uid.startswith("a:"):
            return self.unit_names.get(uid) or self.sample.other_names.get(uid) or "A unit"
        return self.battle.enemy_labels.get(int(uid[2:])) or self.sample.other_names.get(uid) or "A unit"

    @staticmethod
    def key(uid: str | None) -> str | None:
        return uid[2:] if uid and uid.startswith("a:") else None

    def aim(self, uid: str | None) -> str | None:
        return self.key(uid) or (self.name(uid) if uid else None)

    def add(
        self, at: float, turn: int, kind: LogKind, text: str, unit: str | None = None, target: str | None = None, **fields
    ) -> None:
        fields.setdefault("step", self.step_index)
        self.log.append(LogEntry(t=round(at, 1), turn=turn, kind=kind, text=text, unit=unit, target=target, **fields))

    @staticmethod
    def bump(d: dict[str, int], uid: str, n: int) -> None:
        d[uid] = d.get(uid, 0) + n

    def casts_magic(self, uid: str, now: StepUnit | None, spell: int) -> bool:
        """Whether a unit could have cast `spell`: yours that know it, or anyone who fights with magic. (The
        history's spell byte is only read for magic entries; this keeps a misread from naming one for a sword.)"""
        if now is not None and spell in now.spells:
            return True
        weapon = (
            self.weapons.get(uid) if uid.startswith("a:") else getattr(self.battle.enemy_stats.get(int(uid[2:])), "weapon", "")
        )
        return weapon in ("reason", "faith", "dark")

    def use(self, uid: str, kind: UsageKind, ident: int, name_: str, spent: int = 0, damage: int = 0) -> None:
        u = self.usage.setdefault(uid, {}).setdefault(
            (kind, ident), Usage(kind=kind, id=ident, name=name_, weapon=self.support.weapon_kind(kind, ident))
        )
        u.times += 1
        u.spent += spent
        u.damage += damage

    def has_bars(self, uid: str) -> bool:
        """Whether a unit can have several HP bars: a monster, or one of the others whose class wasn't read."""
        stats = None if uid.startswith("a:") else self.battle.enemy_stats.get(int(uid[2:]))
        return not uid.startswith("a:") and (stats is None or stats.class_id is None or stats.class_id in MONSTER_CLASSES)

    @staticmethod
    def source(step: HistoryStep, uid: str) -> str | None:
        """Who caused a change to this unit in a step: the other side of the action."""
        a, target = step.actor, step.target
        if step.phase_start:
            return None
        if step.gambit is not None and uid != a:  # a gambit hits every unit in its area
            return a
        return target if uid == a else a if uid == target else None

    def run(self, steps: tuple[HistoryStep, ...], times: list[float], pulse_marks: list[tuple[int, float]]) -> None:
        marks = sorted(pulse_marks)
        for i, step in enumerate(steps):
            self.step_index = i
            for pos, at in marks:
                if pos == i:
                    self.add(at, step.turn, "pulse", "Turned back time with Divine Pulse.")
            self.read_step(i, step, times[i] if i < len(times) else 0.0)
        self.step_index = None
        for pos, at in marks:
            if pos >= len(steps):
                self.add(at, steps[-1].turn if steps else 0, "pulse", "Turned back time with Divine Pulse.", step=pos)

    def read_step(self, i: int, step: HistoryStep, at: float) -> None:
        state = self.state
        changes: dict[str, tuple[int, StepUnit]] = {}  # HP change (a level-up's HP aside) and the state before
        placed: dict[str, tuple[int, int, int]] = {}  # units this step moved, hurt or healed: where they are now
        before: dict[str, StepUnit] = {}
        for u in step.units:
            prev = state.get(u.uid)
            if prev is not None:
                before[u.uid] = prev
            if prev is None or (prev.x, prev.y, prev.hp) != (u.x, u.y, u.hp):
                placed[u.uid] = (u.x, u.y, u.hp)
            if prev is not None:
                self.bump(self.tiles, u.uid, abs(u.x - prev.x) + abs(u.y - prev.y))
                grown = max(0, u.max_hp - prev.max_hp) if u.max_hp is not None and prev.max_hp is not None else 0
                changes[u.uid] = (u.hp - prev.hp - grown, prev)
            state[u.uid] = u
        hurt = {uid: -d for uid, (d, _) in changes.items() if d < 0}
        gain = {uid: d for uid, (d, _) in changes.items() if d > 0}
        a, target = step.actor, step.target
        # Nobody heals across sides (a green unit's staff on yours aside): a target with more HP after an attack is a
        # monster whose HP bar broke and refilled, which is damage (the bar's remaining HP, at least), or a unit that
        # got HP back as it hit back (Nosferatu, the Crest of Flames), for more than the attack took.
        attacked = (
            target is not None
            and target in gain
            and not step.phase_start
            and a is not None
            and a.startswith("a:") != target.startswith("a:")
            and not (step.action == STEP_SPELL and step.spell in SUPPORT_SPELLS)
        )
        bar_broken = attacked and self.has_bars(target)
        recovered = 0
        if bar_broken:
            hurt[target] = changes[target][1].hp
            del gain[target]
        elif attacked:
            dealt = step.item // 100  # the attacker's damage, as the game keeps it (gamemem.history.ITEM)
            recovered = gain[target] = gain[target] + dealt
            if dealt:
                hurt[target] = dealt
        self.map_steps.append(MapStep(step=i, turn=step.turn, phase=step.phase, actor=a, target=target, units=placed))
        note_extent(self.battle, ((x, y) for x, y, _ in placed.values()))

        if not step.phase_start:
            self.count_usage(step, before, hurt)
        for uid, n in gain.items():
            self.bump(self.healed, uid, n)
            if a is not None and uid != a and not step.phase_start and not (recovered and uid == target):
                self.bump(self.given, a, n)
        for uid, n in hurt.items():
            self.bump(self.taken, uid, n)
            if (source := self.source(step, uid)) is not None:
                self.bump(self.dealt, source, n)
        self.describe(i, step, at, before, hurt, gain, bar_broken, recovered)
        for uid, (_, prev) in changes.items():
            if state[uid].hp > 0 or prev.hp <= 0:
                continue
            self.fall(step, at, uid)

    def count_usage(self, step: HistoryStep, before: dict[str, StepUnit], hurt: dict[str, int]) -> None:
        """What each unit in the action used, and the damage it dealt with it (an attacker's, or a counterattack's).
        A combat art's durability cost is its weapon's: counted for both."""
        state, a, target = self.state, step.actor, step.target
        worn = 0
        for uid, prev in before.items():
            other = target if uid == a else a if uid == target else None
            damage = hurt.get(other, 0) if other is not None else 0
            for kind, ident, spent in used_in_step(prev, state[uid]):
                label = self.support.item_name(ident) if kind != "spell" else self.support.spell_name(ident)
                self.use(uid, kind, ident, label, spent, damage if kind != "item" else 0)
                if uid == a and kind == "weapon":
                    worn += spent
        if a is not None:
            if step.art is not None:
                self.use(
                    a,
                    "art",
                    step.art,
                    self.support.art_name(step.art),
                    worn,
                    hurt.get(target, 0) if target is not None else 0,
                )
            elif step.rally:
                me = state.get(a)
                rallies = [x for x in me.abilities if x in RALLY_ABILITIES] if me is not None else []
                self.use(a, "rally", rallies[0] if len(rallies) == 1 else 0, self.support.rally_name(me))
            elif step.gambit is not None:
                damage = sum(n for uid, n in hurt.items() if uid != a)
                self.use(a, "gambit", step.gambit, self.support.gambit_name(step.gambit), 1, damage)

    def describe(
        self,
        i: int,
        step: HistoryStep,
        at: float,
        before: dict[str, StepUnit],
        hurt: dict[str, int],
        gain: dict[str, int],
        bar_broken: bool,
        recovered: int,
    ) -> None:
        """The step's line in the log. `recovered`: the HP the unit attacked got back as it hit back."""
        add, name, key, aim = self.add, self.name, self.key, self.aim
        a, target = step.actor, step.target
        # The spell the actor cast, whatever it did with it (an attack, a heal): the one whose uses it spent (yours),
        # else the history's own (ACTION_SPELL), when the actor fights with magic or knows that spell.
        cast: str | None = None
        if a is not None and not step.phase_start and step.art is None and step.gambit is None and not step.rally:
            prev, now = before.get(a), self.state.get(a)
            spent = [n for kind, n, _ in used_in_step(prev, now) if kind == "spell"] if prev and now else []
            if spent:
                cast = self.support.spell_name(spent[0])
            elif step.action == STEP_SPELL and step.spell is not None and self.casts_magic(a, now, step.spell):
                cast = self.support.spell_name(step.spell)
        if step.phase_start:
            if i == 0:
                text = "Fight!"
            elif step.phase == 0:
                text = f"Turn {step.turn}: began player phase."
            else:
                text = f"Began {PHASES.get(step.phase, 'other')} phase."
            add(at, step.turn, "phase", text, phase=step.phase)
        elif step.gambit is not None:
            # "Byleth used Assembly on Bandit 1.": the unit it was aimed at. It hits (or helps) everyone in its area:
            # all of that counts toward the user's damage and healing, but only the target is named.
            gambit = self.support.gambit_name(step.gambit)
            hit = [(uid, n) for uid, n in hurt.items() if uid != a]
            on = f" on {name(target)}" if target is not None else ""
            restored = sum(n for uid, n in gain.items() if uid != a) or None
            add(
                at,
                step.turn,
                "gambit",
                f"{name(a)} used {gambit}{on}.",
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                dealt=sum(n for _, n in hit) or None,
                restored=restored,
                phase=step.phase,
                detail=gambit,
            )
        elif step.art is not None and not (
            target is not None and (target in hurt or not (a and a.startswith("a:") and target.startswith("a:")))
        ):
            # A combat art that isn't an attack: on one of your own (Swap, Draw Back...) or on nobody.
            art = self.support.art_name(step.art)
            on = f" on {name(target)}" if target is not None else ""
            restored = gain.get(a or "") if target is None else None
            text = f"{name(a)} used {art}{on}." + (f" Recovered {restored} HP." if restored else "")
            add(
                at,
                step.turn,
                "art",
                text,
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                restored=restored,
                phase=step.phase,
                detail=art,
            )
        elif step.rally:
            rally = self.support.rally_name(self.state.get(a or ""))
            on = f" on {name(target)}" if target is not None else ""
            add(
                at,
                step.turn,
                "rally",
                f"{name(a)} used {rally}{on}.",
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                phase=step.phase,
                detail=rally,
            )
        elif (spell := self.support.support_spell(step)) is not None and (target is None or target not in hurt):
            # A staff: "Flayn used Rescue on Lysithea.", with the HP it restored if any (Fortify heals everyone near).
            restored = gain.get(target, 0) if target is not None else sum(n for uid, n in gain.items() if uid != a)
            on = f" on {name(target)}" if target is not None else ""
            add(
                at,
                step.turn,
                "heal" if restored else "spell",
                f"{name(a)} used {spell}{on}." + (f" Restored {restored} HP." if restored else ""),
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                restored=restored or None,
                phase=step.phase,
                detail=spell,
            )
        elif step.action == STEP_ITEM and target is None:
            item = self.support.item_used(step)
            text = f"{name(a)} used {item or 'an item'}." + (f" Recovered {gain[a]} HP." if a in gain else "")
            add(
                at,
                step.turn,
                "item",
                text,
                key(a),
                actor_id=a,
                restored=gain.get(a or ""),
                phase=step.phase,
                detail=item,
            )
        # A heal has a target too, and its action code can be an attack's (0x03, seen in game): a target that got
        # HP back was healed, not attacked.
        elif target is not None and (
            target in hurt
            or recovered
            or (
                (step.action in (STEP_ATTACK, STEP_DEFEAT) or step.art is not None)
                and target not in gain
                and not (a and a.startswith("a:") and target.startswith("a:"))
            )
        ):
            art = self.support.art_name(step.art) if step.art is not None else None
            used = art or cast
            text = f"{name(a)}'s {used or 'attack'} dealt {hurt.get(target, 0)} damage to {name(target)}."
            if bar_broken:
                text = f"{name(a)}'s {used or 'attack'} broke one of {name(target)}'s HP bars."
            if a in hurt:
                text += f" {name(target)} hit back for {hurt[a]}{f' and recovered {recovered} HP' if recovered else ''}."
            elif recovered:
                text += f" {name(target)} recovered {recovered} HP."
            add(
                at,
                step.turn,
                "attack",
                text,
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                dealt=hurt.get(target, 0),
                taken=hurt.get(a or "", 0),
                phase=step.phase,
                detail=used,
            )
            for uid in (a, target):
                if uid is not None:
                    self.bump(self.fought, uid, 1)
        elif target is not None and target in gain:
            add(
                at,
                step.turn,
                "heal",
                f"{name(a)} used {cast} on {name(target)}. Restored {gain[target]} HP."
                if cast
                else f"{name(a)} restored {gain[target]} HP to {name(target)}.",
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                restored=gain[target],
                phase=step.phase,
                detail=cast,
            )
        elif target is not None and a and a.startswith("a:") and target.startswith("a:"):
            # Something done to one of your own that changed no HP and isn't identified: not an attack.
            add(
                at,
                step.turn,
                "act",
                f"{name(a)} acted on {name(target)}.",
                key(a),
                aim(target),
                actor_id=a,
                target_id=target,
                phase=step.phase,
            )
        elif a in gain:
            add(
                at,
                step.turn,
                "item",
                f"{name(a)} recovered {gain[a]} HP.",
                key(a),
                actor_id=a,
                restored=gain[a],
                phase=step.phase,
            )
        elif step.action == STEP_WAIT:
            add(
                at,
                step.turn,
                "move" if step.moved else "wait",
                f"{name(a)} {'moved' if step.moved else 'waited'}.",
                key(a),
                actor_id=a,
                phase=step.phase,
            )
        else:
            add(at, step.turn, "act", f"{name(a)} acted.", key(a), actor_id=a, phase=step.phase)

    def fall(self, step: HistoryStep, at: float, uid: str) -> None:
        """A unit's HP reaching 0 in this step: your unit fell, or another was killed."""
        add, name, key, aim = self.add, self.name, self.key, self.aim
        source = self.source(step, uid)
        if uid.startswith("a:"):
            self.fell_to[uid] = source
            add(
                at,
                step.turn,
                "fell",
                f"{name(uid)} fell.",
                key(uid),
                actor_id=uid,
                target_id=source,
                phase=step.phase,
            )
        else:
            self.killed_by[uid] = source
            if source is not None:
                add(
                    at,
                    step.turn,
                    "defeat",
                    f"{name(source)} killed {name(uid)}.",
                    key(source),
                    aim(uid),
                    actor_id=source,
                    target_id=uid,
                    phase=step.phase,
                )
            else:
                add(
                    at,
                    step.turn,
                    "defeat",
                    f"{name(uid)} was killed.",
                    target=aim(uid),
                    target_id=uid,
                    phase=step.phase,
                )

    def finish(self) -> dict[str, int]:
        """Put the log, the map steps and the totals on the battle. Returns each unit's HP as the history left it."""
        battle, state = self.battle, self.state
        fought, killed_by, fell_to, usage = self.fought, self.killed_by, self.fell_to, self.usage
        battle.log = self.log
        battle.map_steps = self.map_steps
        for unit in battle.units:
            uid = f"a:{unit.key}"
            if uid in state:
                unit.damage_dealt, unit.damage_taken = self.dealt.get(uid, 0), self.taken.get(uid, 0)
                unit.healed, unit.healing_given = self.healed.get(uid, 0), self.given.get(uid, 0)
                unit.tiles_moved = self.tiles.get(uid, 0)
                unit.usage = sorted(usage.get(uid, {}).values(), key=lambda u: (-u.times, -u.spent, u.name))
                # Fights and defeats from the history too: the game's counters can read as no change over a whole
                # battle (see ReplayBuilder.set_located), and the history is the timeline that stands.
                unit.combats = fought.get(uid, 0)
                unit.defeats = sum(1 for s in (*killed_by.values(), *fell_to.values()) if s == uid)
        for slot, stats in battle.enemy_stats.items():
            uid = f"e:{slot}"
            if uid in state:
                stats.usage = sorted(usage.get(uid, {}).values(), key=lambda u: (-u.times, -u.spent, u.name))
                stats.damage_dealt, stats.damage_taken = self.dealt.get(uid, 0), self.taken.get(uid, 0)
                stats.tiles_moved = self.tiles.get(uid, 0)
                source = killed_by.get(uid)
                stats.defeated_by = self.name(source) if source is not None else None
                # The other units' fight and defeat counters aren't turned back by a Divine Pulse (yours are): count
                # them from the history instead.
                stats.combats = fought.get(uid, 0)
                stats.defeats = sum(1 for s in (*killed_by.values(), *fell_to.values()) if s == uid)
        return {uid: u.hp for uid, u in state.items()}


class ReplayBuilder:
    """Builds the battle's replay frame. The tracker owns one; it keeps no state of its own between calls."""

    def __init__(self, support: BattleSupport) -> None:
        self.support = support

    def replay(
        self,
        battle: Battle,
        sample: BattleSample,
        steps: tuple[HistoryStep, ...],
        times: list[float],
        pulse_marks: list[tuple[int, float]],
    ) -> dict[str, int]:
        """Rebuild the log, the replay's map steps and every unit's totals from the game's history. Returns each
        unit's HP as the history left it (by uid)."""
        work = _ReplayPass(self.support, battle, sample)
        work.run(steps, times, pulse_marks)
        return work.finish()

    def set_located(self, battle: Battle, sample: BattleSample) -> bool:
        """Army and enemy HP totals, when current HP is located. Returns whether they changed."""
        before = (battle.army_hp, battle.enemy_hp, [(u.x, u.y, u.acted, u.look, u.allegiance) for u in battle.units])
        by_key = {u.key: u for u in battle.units}
        for a in sample.army:
            unit = by_key.get(a.key)
            if unit is not None and a.x is not None and a.y is not None:
                unit.x, unit.y = a.x, a.y
            if unit is not None:
                unit.acted = a.acted
                unit.class_id, unit.character, unit.female = a.class_id, a.character, a.female
                unit.weapon = a.weapon
                if a.allegiance is not None:
                    unit.allegiance = a.allegiance
                unit.look = (byleth_look(battle.scenario, True) or a.look or unit.look) if a.character in (0, 1) else None
        army = [a for a in sample.army if a.hp is not None]
        if army:
            battle.army_hp = sum(a.hp for a in army)
            battle.army_max_hp = sum(a.values.get("hp", 0) for a in army)
            for a in army:
                unit = by_key.get(a.key)
                if unit is not None:
                    unit.hp = a.hp
        # Fights and defeats this battle, exact: the counters now against the roster's from before the battle.
        units = {u.key: u for u in battle.units}
        for a in sample.army:
            unit = units.get(a.key)
            if unit is None or unit.damage_dealt is not None:
                continue  # with the game's history read, its fights and defeats come from there (replay)
            if None not in (a.combats, a.combats_start):
                unit.combats = max(0, a.combats - a.combats_start)
            if None not in (a.victories, a.victories_start):
                unit.defeats = max(0, a.victories - a.victories_start)
        enemies = [e for e in sample.enemies if e.hp is not None and e.is_foe]
        if enemies:
            battle.enemy_hp = sum(max(0, e.hp) for e in enemies)
            battle.enemy_max_hp = sum(e.max_hp for e in enemies)
            battle.enemies_defeated = sum(1 for e in enemies if e.hp <= 0)  # defeated units stay in memory with no HP
        note_extent(battle, ((a.x, a.y) for a in (*sample.army, *sample.enemies)))
        return (battle.army_hp, battle.enemy_hp, [(u.x, u.y, u.acted, u.look, u.allegiance) for u in battle.units]) != before

    def set_terrain(self, battle: Battle, sample: BattleSample) -> bool:
        """Keep the map's terrain once known (the import's data/maps.json; a later read for another map replaces it).
        Returns whether it changed."""
        if not sample.terrain:
            return False
        grid = [list(row) for row in sample.terrain]
        if grid == battle.terrain:
            return False
        battle.terrain = grid
        battle.terrain_tiles = self.support.terrain_tiles(grid)
        battle.map_id = sample.map_id
        note_extent(battle, [(len(grid[0]) - 1, len(grid) - 1)] if grid and grid[0] else [])
        return True

    def set_scenario(self, battle: Battle, sample: BattleSample) -> bool:
        """Which battle this is, once read. Returns whether it changed."""
        if sample.scenario is None or sample.scenario == battle.scenario:
            return False
        battle.scenario = sample.scenario
        battle.map_name = self.support.scenario_name(sample.scenario)
        return True

    @staticmethod
    def set_quest(battle: Battle, sample: BattleSample) -> bool:
        """The quest the battle is for, once read. Returns whether it changed."""
        if sample.quest is None or sample.quest == battle.quest:
            return False
        battle.quest = sample.quest
        return True

    @staticmethod
    def set_cursor(battle: Battle, sample: BattleSample) -> bool:
        """Where the map cursor is, once read. Returns whether it moved."""
        cursor = sample.cursor
        if cursor is None or not all(0 <= v < MAP_SIZE for v in cursor) or cursor == battle.cursor:
            return False
        battle.cursor = cursor
        return True

    @staticmethod
    def set_danger(battle: Battle, sample: BattleSample) -> bool:
        """The danger zones the game shows (its Danger Area, and the enemies marked), once read. Returns whether
        they changed."""
        if sample.danger_area is None:
            return False
        marked = sorted(sample.danger_marked)
        if sample.danger_area == battle.danger_area and marked == battle.danger_marked:
            return False
        battle.danger_area, battle.danger_marked = sample.danger_area, marked
        return True

    def set_resources(self, unit: BattleUnitStats, a: ArmySample) -> bool:
        """What the unit has left: spell uses, weapon durability, consumables. Returns whether it changed."""
        if not a.spells:
            return False  # its battle record wasn't read this time
        before = (
            unit.spell_uses_left,
            unit.spell_uses_full,
            unit.weakest_weapon,
            unit.broken_weapons,
            unit.consumables_left,
            unit.inventory,
            unit.arts,
            unit.accessory,
        )
        unit.inventory = self.support.inventory(
            a.items,
            a.spells,
            a.spell_ids,
            equipped_item_id=a.equipped_item_id if a.equipped_weapon else None,
            equipped_accessory_id=a.equipped_accessory_id,
        )
        unit.accessory = a.accessory
        unit.arts = list(a.arts)
        weapons = [uses for item, uses in a.items if item in WEAPONS]
        unit.spell_uses_left = sum(a.spells)
        unit.spell_uses_full = max(unit.spell_uses_full or 0, unit.spell_uses_left)
        unit.weakest_weapon = min((n for n in weapons if n > 0), default=None)
        unit.broken_weapons = sum(1 for n in weapons if n == 0)
        unit.consumables_left = sum(uses for item, uses in a.items if item in CONSUMABLES)
        return (
            unit.spell_uses_left,
            unit.spell_uses_full,
            unit.weakest_weapon,
            unit.broken_weapons,
            unit.consumables_left,
            unit.inventory,
            unit.arts,
            unit.accessory,
        ) != before

    @staticmethod
    def count_actions(unit: BattleUnitStats, before: ArmySample, after: ArmySample) -> bool:
        """Add what the unit spent since the last sample. Returns True if spell uses came back, which only happens
        when time is turned back."""
        if not before.spells or not after.spells:
            return False  # the unit's battle record wasn't read for one of the samples: nothing to compare
        unit.weapon_uses = max(
            0, unit.weapon_uses + uses_spent(uses_by_item(before.items, WEAPONS), uses_by_item(after.items, WEAPONS))
        )
        unit.item_uses = max(
            0,
            unit.item_uses + uses_spent(uses_by_item(before.items, CONSUMABLES), uses_by_item(after.items, CONSUMABLES)),
        )
        if len(before.spells) != len(after.spells):
            return False
        # A slot going from 0 to full is a spell just learned (a rank-up mid-battle), not uses coming back.
        returned = sum(n - b for b, n in zip(before.spells, after.spells) if n > b > 0)
        unit.spells_cast += sum(b - n for b, n in zip(before.spells, after.spells) if b > n)
        if returned:
            unit.spells_cast = max(0, unit.spells_cast - returned)  # undone: those casts didn't happen after all
            return True
        return False

    @staticmethod
    def set_enemies(battle: Battle, sample: BattleSample) -> None:
        battle.enemies_now = sum(1 for e in sample.enemies if e.alive and e.is_foe)

    @staticmethod
    def set_power(battle: Battle, sample: BattleSample) -> None:
        battle.army_power = round(sum(power(a.values, a.level) for a in sample.army if a.adjutant_of is None), 1)
        battle.enemy_power = round(sum(e.power for e in sample.enemies if e.alive and e.is_unit), 1)
