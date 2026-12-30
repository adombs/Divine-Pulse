"""The other units on the battle map: their labels ("Bandit 2") and what each read shows of them."""

from __future__ import annotations

from ..domain.battle import Battle, BattleSample, EnemySample, EnemyStats
from ..domain.combat import EQUIPMENT
from .battle_support import BattleSupport


def track_enemies(battle: Battle, sample: BattleSample, support: BattleSupport) -> bool:
    """Per-unit stats for the other units on the map (Battle.enemy_stats), as this read shows them: who each
    one is, where, its HP, and whether it's on the map at all. Damage and moves come from the game's history
    (ReplayBuilder.replay). Returns whether anything shown on the map changed."""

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
            stats.inventory = support.inventory(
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


def label_enemies(battle: Battle, sample: BattleSample) -> None:
    """Name new other units "<name or class> <n>", numbered per name in pool order; a character of their own
    (Jeralt, Solon) by their name alone."""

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
