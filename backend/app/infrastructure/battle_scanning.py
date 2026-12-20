"""Battle samples for the scanner (polling.py): what one read of the game says about the battle in progress.

The scanner reads the game; this turns a read into a `BattleSample` for the battle tracker
(application/battle_tracking.py), naming the units the tracker's way, and the game's battle history into steps.
"""

from __future__ import annotations

import logging

from ..bonuses import BonusTable
from ..domain.battle import (
    ArmySample,
    BattleSample,
    EnemySample,
    HistoryStep,
    StepUnit,
    guest_key,
    power,
    side_of,
)
from ..domain.units import unit_key
from ..gamemem.combat import movement, weapon_kind
from ..gamemem.fe3h import EQUIPPED_WEAPON, Snapshot, decode_player_name, decode_roster
from ..gamemem.fog import fogged
from ..gamemem.units import GameData, to_reading, unit_name
from ..inventory import EQUIPMENT, item_name
from ..storage import NotFound, RunStore

log = logging.getLogger(__name__)


def history_steps(
    entries: list, start: int | None, keys: dict[int, str], on_map: list, guests: dict[int, str] | None = None
) -> tuple[HistoryStep, ...]:
    """The game's battle history (gamemem.history.HistoryEntry) with units named the tracker's way: "a:<key>" for
    the army (guests included: `guests`, pool slot -> unit key), "e:<slot>" for the others. `start`: the pool slot of
    index 0 (none yet: no history)."""
    if start is None:
        return ()
    # Army units not on the map (adjutants) are left out: the history lists them too. Other units off the map now
    # (reinforcements still to come, a unit the story took off it) stay in: when each is on the map is tracked as
    # the battle goes (Battle.map_presence), as they come and go.
    hidden = {f"a:{keys[u.character]}" for u in on_map if u.off_map and u.army and u.character in keys}
    on_map = [u for u in on_map if not u.off_map]
    army = {u.slot: keys[u.character] for u in on_map if u.army and u.character in keys}
    army.update(guests or {})
    # A unit that fell has no live battle copy any more, so its record no longer reads as the army's. (Some army
    # units also have a second record that isn't theirs to play: only a character with no army record is taken.)
    fielded = {keys[u.character] for u in on_map if u.army and u.character in keys}
    for u in on_map:
        if not u.army and u.character in keys and keys[u.character] not in fielded and u.hp == 0:
            army[u.slot] = keys[u.character]

    def uid(index: int | None) -> str | None:
        if index is None:
            return None
        slot = start + index
        return f"a:{army[slot]}" if slot in army else f"e:{slot}"

    steps = []
    for entry in entries:
        units = []
        for u in entry.units:
            if u.character is None:
                units.append(StepUnit(uid(u.index), u.hp, u.x, u.y))
            elif u.character in keys:
                units.append(
                    StepUnit(
                        f"a:{keys[u.character]}", u.hp, u.x, u.y, u.max_hp, u.items, u.spell_uses, u.spells, u.abilities
                    )
                )
        units = [u for u in units if u.uid not in hidden]
        target = uid(entry.target)
        if entry.rallied is not None and entry.rallied in keys:  # Rally names the unit rallied by character ID
            target = f"a:{keys[entry.rallied]}"
        steps.append(
            HistoryStep(
                entry.turn,
                entry.phase,
                entry.phase_start,
                entry.action,
                uid(entry.actor),
                target,
                entry.moved,
                tuple(units),
                entry.item,
                entry.spell,
                entry.art,
                entry.rally,
                entry.gambit,
            )
        )
    return tuple(steps)


def build_sample(
    store: RunStore,
    bonuses: BonusTable,
    memory,
    snapshot: Snapshot,
    run_id: str,
    data: GameData,
    pool: list,
    located: dict,
    read,
    lit=None,
    danger=None,
) -> BattleSample:
    """One battle sample: the army units in the battle (on-screen values), your guests, and the other units on the
    map, from a read of the game (`pool`: the battle's unit records; `located`: turn, cursor and the like; `read`:
    the battle history; `lit`: the tiles your side sees in fog; `danger`: the danger zones shown)."""
    try:
        run = store.get(run_id)
        units = run.units
    except NotFound:
        units = {}
    player_name = decode_player_name(snapshot.player_name)
    # Units in the pool that aren't on the map: adjutants, and reinforcements still to come.
    on_map = [u for u in pool if not u.off_map and not _stand_in(u)]
    records = {u.character: u for u in on_map if u.army}
    by_index = {u.pool_index: u.character for u in on_map if u.army and u.pool_index is not None}
    # An army unit off the map is the adjutant of the unit it's attached to; with none, it isn't in the battle.
    benched = {u.character: u for u in pool if u.army and u.off_map and u.character not in records}
    adjutants = {c: by_index.get(u.attached_to) for c, u in benched.items()}
    start_counts = {c: (fights, wins) for c, fights, wins in snapshot.start_counts}
    gambit_uses = dict(snapshot.gambit_uses)
    army = []
    # Character ID -> unit key, for the game's history: the whole army, since units that fell are no longer in
    # the battle but are still in its history.
    keys: dict[int, str] = {}
    army_names: dict[str, str] = {}  # uid -> name, for units the history names that aren't in the battle any more
    roster = decode_roster(snapshot.roster)
    for unit in roster:
        name = unit_name(unit, data, player_name)
        keys[unit.character] = next((k for k, u in units.items() if u.game_id == unit.character), None) or unit_key(
            name
        )
        stored = units.get(keys[unit.character])
        army_names[f"a:{keys[unit.character]}"] = stored.name if stored else name
    for unit in roster:
        if unit.character not in snapshot.in_battle or adjutants.get(unit.character, unit.character) is None:
            continue
        key = keys[unit.character]
        stored = units.get(key)
        reading = to_reading(
            unit,
            data,
            bonuses,
            player_name=player_name,
            current_personal=stored.personal_ability if stored else None,
            scenario=snapshot.scenario,
            in_battle=True,
            gambit_uses=gambit_uses.get(unit.character),
        )
        ability = reading.abilities
        # The battle's values are the unit's own: the battalion's Charm leaves them when its endurance runs out,
        # which isn't a stat going down (that only happens with a Divine Pulse).
        own_values = {k: v - (ability.battalion_bonus or {}).get(k, 0) for k, v in reading.values.items()}
        name = stored.name if stored else reading.name_candidates[0]
        record = records.get(unit.character) or benched.get(unit.character)
        items, spells = (record.items, record.spell_uses) if record else ((), ())
        accessory_id = (
            next((item for item, _ in record.items if item in EQUIPMENT), None)
            if record
            else (EQUIPMENT.start + unit.accessory if unit.accessory is not None else None)
        )
        accessory = item_name(accessory_id) if accessory_id is not None else None
        hp, x, y = (record.hp, record.x, record.y) if unit.character in records else (None, None, None)
        combats, victories = (record.combats, record.victories) if record else (None, None)
        combats_start, victories_start = start_counts.get(unit.character, (None, None))
        partner = adjutants.get(unit.character)
        army.append(
            ArmySample(
                key,
                name,
                reading.class_name or "",
                unit.level,
                own_values,
                items,
                spells,
                hp,
                x,
                y,
                combats,
                victories,
                combats_start,
                victories_start,
                record.acted if record else None,
                keys.get(partner) if partner is not None else None,
                unit.class_id,
                unit.character,
                unit.character in data.female,
                _weapon(record) if record else "",
                record.spells if record else (),
                tuple(data.combat_arts.get(art, f"Combat art {art}") for art in unit.arts),
                record.equipped == EQUIPPED_WEAPON if record else False,
                record.item_slot_0 if record else None,
                accessory,
                accessory_id,
                look=reading.look if reading.look is not None else stored.look if stored else None,
                # An unresolved name keeps the stored assignment; its runtime state isn't attached to it.
                battalion=(ability.battalion if ability.battalion is not None
                           else stored.battalion if stored else None),
                battalion_id=(ability.battalion_id if ability.battalion is not None
                              else stored.battalion_id if stored else None),
                battalion_exp=ability.battalion_exp,
                battalion_endurance=ability.battalion_endurance,
                gambit_uses=ability.gambit_uses,
                rattled=record.rattled if record else None,
                allegiance=record.allegiance if record else None,
            )
        )
    enemies = []
    # Your own characters are never the other side: the pool also holds a second record of some army units, and
    # the records of your units that fell (still in the roster, no longer in the battle).
    own = {u.character for u in pool if u.army} | {u.character for u in roster}
    guest_slots: dict[int, str] = {}
    for other in sorted(on_map, key=lambda u: u.slot):
        if other.army or other.character in own:
            continue
        game_class = data.classes.get(other.class_id)
        name, character = _other_name(other.character, data)
        values = {k: v + (game_class.boosts.get(k, 0) if game_class else 0) for k, v in other.raw.items()}
        if side_of(other.team, name) == "player":
            # On your side without being in the roster: one of your units for this battle (a guest). The key is
            # the one the roster gives the character, so it carries over if they join or come back.
            key = guest_key(
                name, character, other.slot, game_class.name if game_class else "", units
            )
            if key in keys.values() or key in guest_slots.values():
                continue
            guest_slots[other.slot] = key
            if character is not None:
                keys[other.character] = key
            army_names[f"a:{key}"] = units[key].name if key in units else name or key
            accessory_id = next((item for item, _ in other.items if item in EQUIPMENT), None)
            army.append(
                ArmySample(
                    key,
                    name or key,
                    game_class.name if game_class else "",
                    other.level,
                    values,
                    other.items,
                    other.spell_uses,
                    other.hp,
                    other.x,
                    other.y,
                    other.combats,
                    other.victories,
                    0,  # (a record's counters start at 0 for the battle)
                    0,
                    other.acted,
                    None,
                    other.class_id,
                    character,
                    other.character in data.female,
                    _weapon(other),
                    other.spells,
                    (),
                    other.equipped == EQUIPPED_WEAPON,
                    other.item_slot_0,
                    item_name(accessory_id) if accessory_id is not None else None,
                    accessory_id,
                    allegiance=other.allegiance,
                    rattled=other.rattled,
                    guest=True,
                )
            )
            continue
        enemies.append(
            EnemySample(
                game_class.name if game_class else "",
                other.level,
                round(power(values, other.level), 1),
                values.get("hp", 0),
                other.hp,
                other.slot,
                other.x,
                other.y,
                # A defeated unit's record stays in the pool with no HP left: kept, so its last fight counts.
                name,
                other.combats,
                other.victories,
                _weapon(other),
                other.class_id,
                other.character in data.female,
                side_of(other.team, name),
                character,
                other.character,
                allegiance=other.allegiance,
                items=other.items,
                spells=other.spell_uses,
                spell_ids=other.spells,
                equipped_weapon=other.equipped == EQUIPPED_WEAPON,
                equipped_item_id=other.item_slot_0,
                movement=_movement(other),
            )
        )
    terrain_of = getattr(memory, "battle_terrain", None)
    on_this_map = terrain_of(on_map) if terrain_of and on_map else None
    steps = history_steps(*read, keys, pool, guest_slots) if read else ()
    return BattleSample(
        tuple(sorted(army, key=lambda a: a.key)),
        tuple(sorted(enemies, key=lambda e: (e.class_name, e.level, e.power, e.slot))),
        snapshot.battle_key,
        located.get("turn"),
        located.get("divine_pulse_charges"),
        steps,
        {**army_names, **{f"e:{u.slot}": _other_name(u.character, data)[0] for u in pool if not u.army}}
        if steps
        else {},
        # For working out fights from HP changes when the history can't be read (gamemem/pairing.py).
        tuple(on_map),
        {**{u.slot: keys[u.character] for u in on_map if u.army and u.character in keys}, **guest_slots},
        on_this_map[1] if on_this_map else None,
        located.get("scenario"),
        on_this_map[0] if on_this_map else None,
        (located["cursor_x"], located["cursor_y"])
        if located.get("cursor_x") is not None and located.get("cursor_y") is not None
        else None,
        # Other units in the pool but not on the map now: reinforcements still to come, and units the story took
        # off it (Tomas when he turns out to be Solon), for when to show them in the replay.
        frozenset(
            f"e:{u.slot}"
            for u in pool
            if (u.off_map or _stand_in(u)) and not u.army and u.character not in own and u.team != 0
        ),
        quest=located.get("quest"),
        # Out of your units' sight in a battle with fog of war: kept and counted, just not shown.
        fogged=fogged(on_map, lit),
        danger_area=danger[0] if danger else None,
        danger_marked=danger[1] if danger else frozenset(),
    )


def _stand_in(unit) -> bool:
    """A record in the pool that isn't a unit on the map though it isn't flagged off it: max HP 1. Seen in The Remire
    Calamity: two "Rampaging Villagers" (34 HP of 1) on the tiles where two real ones appear later, gone when the
    reinforcements come."""
    return not unit.army and unit.raw.get("hp", 0) <= 1


def _other_name(character: int, data: GameData) -> tuple[str, int | None]:
    """The name of a unit that isn't yours, and its character ID if it's a character of their own (a student such as
    Lorenz, or a story character such as Jeralt or Solon) rather than a generic unit ("Bandit")."""
    named = data.characters.get(character)
    if named:
        return named.name, character
    if character in data.npc_names:
        return data.npc_names[character], character
    return data.generic_names.get(character, ""), None


def _movement(unit) -> int | None:
    """How many spaces a unit can move now (combat.movement), None if the game data can't say."""
    try:
        return movement(unit)
    except Exception:
        return None


def _weapon(unit) -> str:
    """The map icon's weapon for a unit (combat.weapon_kind), "" if the game data can't say."""
    try:
        return weapon_kind(unit)
    except Exception:
        return ""
