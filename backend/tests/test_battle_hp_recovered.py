"""A unit with more HP after it was attacked: a monster's next HP bar, or a unit that got HP back as it hit back."""

from datetime import datetime, timedelta, timezone

import pytest

from app.battle import STEP_ATTACK, ArmySample, BattleSample, BattleTracker, EnemySample, HistoryStep, StepUnit
from app.domain.battle import STEP_SPELL

T0 = datetime(2026, 10, 14, 1, 0, tzinfo=timezone.utc)
STATS = {"hp": 40, "mv": 4, "str": 10, "mag": 20, "dex": 15, "spd": 14, "lck": 8, "def": 5, "res": 12, "cha": 11}
PRIEST, WARRIOR, DEMONIC_BEAST = 10, 25, 64
HEAL, MIASMA = 24, 14


def u(uid, hp):
    return StepUnit(uid, hp, 1, 1, 40 if uid.startswith("a:") else None)


def fight(step, before, *, class_id=WARRIOR, side="enemy"):
    """The battle after one action, from the units' HP `before` it."""
    byleth = ArmySample("byleth", "Byleth", "Mage", 16, STATS, (), (5,), 40, 1, 1)
    foe = EnemySample("Fighter", 15, 100.0, 40, 40, 7, 3, 3, class_id=class_id, side=side)
    start = HistoryStep(1, 0, True, units=tuple(u(uid, hp) for uid, hp in before.items()))
    tracker = BattleTracker()
    tracker.update(BattleSample((byleth,), (foe,), "k", 1, 6, (start, step)), "run", T0 + timedelta(seconds=1))
    return tracker.battle


def attack(actor, target, units, **fields):
    return HistoryStep(1, 0 if actor.startswith("a:") else 1, False, fields.pop("action", STEP_ATTACK), actor, target,
                       units=tuple(u(uid, hp) for uid, hp in units.items()), **fields)


def test_your_unit_that_hit_back_and_recovered_hp_has_no_hp_bar_to_break():
    # Seen in a recording (A Skirmish at Dawn): Kostas misses Byleth, whose Crest of Flames restores 3 HP on the counter.
    battle = fight(attack("e:7", "a:byleth", {"a:byleth": 21, "e:7": 18}, item=3), {"a:byleth": 18, "e:7": 29})
    row = battle.log[-1]
    assert (row.kind, row.dealt, row.taken) == ("attack", 0, 11)
    assert row.text == "Fighter 1's attack dealt 0 damage to Byleth. Byleth hit back for 11 and recovered 3 HP."
    byleth, foe = battle.units[0], battle.enemy_stats[7]
    assert (byleth.damage_taken, byleth.damage_dealt, byleth.healed) == (0, 11, 3)
    assert (foe.damage_dealt, foe.damage_taken) == (0, 11)
    assert byleth.combats == 1


def test_an_enemy_that_drained_more_than_your_attack_took():
    step = attack("a:byleth", "e:7", {"a:byleth": 36, "e:7": 18}, action=STEP_SPELL, spell=MIASMA, item=503)
    battle = fight(step, {"a:byleth": 40, "e:7": 16}, class_id=PRIEST)
    row = battle.log[-1]
    assert (row.kind, row.dealt, row.taken) == ("attack", 5, 4)
    assert row.text.endswith("dealt 5 damage to Fighter 1. Fighter 1 hit back for 4 and recovered 7 HP.")
    byleth = battle.units[0]
    assert (byleth.damage_dealt, byleth.damage_taken) == (5, 4)
    assert not byleth.healing_given  # the enemy healed itself: not Byleth's doing


def test_recovering_without_hurting_the_attacker():
    battle = fight(attack("e:7", "a:byleth", {"a:byleth": 21, "e:7": 29}, item=3), {"a:byleth": 18, "e:7": 29})
    assert battle.log[-1].text == "Fighter 1's attack dealt 0 damage to Byleth. Byleth recovered 3 HP."


@pytest.mark.parametrize("class_id", [DEMONIC_BEAST, None])  # None: its class wasn't read
def test_a_monsters_bar_still_breaks(class_id):
    battle = fight(attack("a:byleth", "e:7", {"a:byleth": 40, "e:7": 42}, item=2503), {"a:byleth": 40, "e:7": 25}, class_id=class_id)
    row = battle.log[-1]
    assert "broke one of Fighter 1's HP bars" in row.text and row.dealt == 25
    assert battle.units[0].damage_dealt == 25


def test_a_green_units_heal_on_yours_is_a_heal():
    # A Heal's entry holds the HP it restored (1004: 10), as an attack's holds its damage.
    step = attack("e:7", "a:byleth", {"a:byleth": 28, "e:7": 40}, action=STEP_SPELL, spell=HEAL, item=1004)
    battle = fight(step, {"a:byleth": 18, "e:7": 40}, class_id=PRIEST, side="ally")
    row = battle.log[-1]
    assert (row.kind, row.restored) == ("heal", 10)
    assert (battle.units[0].healed, battle.units[0].damage_taken) == (10, 0)
