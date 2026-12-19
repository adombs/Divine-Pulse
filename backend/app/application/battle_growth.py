"""A unit's level-ups and stat gains in a battle: logged as they show, taken back when a Divine Pulse undoes them,
and moved after the action that earned them."""

from __future__ import annotations

from ..domain.battle import (
    ArmySample,
    Battle,
    BattleEvent,
    BattleUnitStats,
    _gain_text,
    _looks_like_level_up,
    _plus_text,
)
from ..domain.units import VALUE_KEYS


def grow(battle: Battle, unit: BattleUnitStats, a: ArmySample, t: float, history: bool) -> bool:
    """Log a unit's level-up or stat gains and take its new values. Returns True if they went down instead,
    which only a Divine Pulse does."""
    diff = {k: a.values[k] - unit.now.get(k, 0) for k in VALUE_KEYS if a.values.get(k, 0) != unit.now.get(k, 0)}
    if a.class_name and unit.class_name and a.class_name != unit.class_name and a.level == unit.level:
        # Another class (a mounted unit's read without its mount, say): its boosts moved the values. Not growth.
        for k, v in diff.items():
            unit.start[k] = unit.start.get(k, 0) + v
        unit.now, unit.class_name = dict(a.values), a.class_name
        return False
    undone = a.level < unit.level or any(v < 0 for v in diff.values())
    if undone:
        # Without the game's history there is no branch to move the undone growth to (BattleTracker._branch_off): take it off
        # the log.
        if not history:
            undo_growth(battle, unit, a)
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


def undo_growth(battle: Battle, unit: BattleUnitStats, a: ArmySample) -> None:
    """Take the unit's level-ups and stat gains that a Divine Pulse undid off the log, newest first, until its
    values are back where they are now."""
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


def order_growth(battle: Battle) -> bool:
    """A level-up shows on screen before the game files the action that earned it (its entry comes once the
    level-up screen closes, and an action worked out from HP changes once its HP shows), so it would read as
    happening before that action. Move it to when the action was logged, if the next actions logged involve the
    unit. Returns whether any moved."""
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
