"""The combat rules fight pairing relies on (gamemem/combat.py), on hand-built fighters with made-up weapons and
abilities, so no game tables are needed: the strike order abilities, ranges, the conditional ability effects and the
odds of linked attacks. The base numbers are in test_combat.py; test_combat_captures.py checks the game's forecasts.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.gamemem import combat
from app.gamemem.battle import BattleUnit
from app.gamemem.combat import (
    ALWAYS, ANY_MAGIC, BOW, BOW_RANGE, BREAKER, CLOSE_COUNTER, DARK, DESPERATION, HP_AT_MOST, INITIATING, LANCE,
    MAGIC_FLAG, QUICK_RIPOSTE, REASON, SWORD, VANTAGE, WIELDING, Arm, Effect, Fighter, Link, Weapon, combat_stats,
    fight_stats, forecast_from, in_range, link_options, max_range,
)  # fmt: skip

STATS = {"hp": 40, "str": 20, "mag": 10, "dex": 20, "spd": 15, "lck": 10, "def": 5, "res": 5}
ATK, HIT, CRIT, AVO, CRIT_AVO = 13, 14, 15, 16, 20  # COMBAT_CODES
STR, SPD = 4, 7  # STAT_CODES
BLOW_SPD = 21  # BLOW_CODES: Darting Blow


def weapon(skill: int = SWORD, *, low: int = 1, high: int = 1, flags: int = 0, spell: bool = False) -> Weapon:
    return Weapon(100 + skill, spell, skill, 5, 80, 0, 0, low, high, flags)


def arm(skill: int = SWORD, **kw) -> Arm:
    return Arm(weapon(skill, **kw), None if kw.get("spell") else 0)


def effect(
    when: tuple[int, int], changes: dict[int, int] | None = None, *, skill: int | None = None, arg1=0, arg2=0
) -> Effect:
    pairs = list((changes or {}).items()) + [(0, 0)] * (3 - len(changes or {}))
    return Effect(tuple(a for _, a in pairs), tuple(c for c, _ in pairs), when, skill, arg1, arg2)


def ability(code: int) -> Effect:
    """An ability known by its code alone (Vantage, Desperation...), as Fighter.has() looks for it."""
    return Effect((0, 0, 0), (code, 0, 0), ALWAYS, None, 0, 0)


def fighter(character: int = 0, *, hp: int = 40, effects=(), **stats) -> Fighter:
    unit = BattleUnit(
        character, True, 17, 7, dict(STATS), hp=hp, x=1, y=1, items=(), slot=character,
        spells=(None,) * 12, spell_uses=(0,) * 12,
    )  # fmt: skip
    return Fighter(unit, {**STATS, **stats}, hp, tuple(effects), (arm(),))


def order(a: Fighter, d: Fighter, d_arm: Arm | None = None, distance: int = 1) -> tuple[str, ...]:
    d_arm = d_arm if d_arm is not None else arm()
    return forecast_from(a, arm(), d, d_arm, fight_stats(a, arm(), d, d_arm, distance)).order


# --- strike order ----------------------------------------------------------------------------------------------------


def test_the_faster_side_strikes_twice():
    assert order(fighter(spd=19), fighter()) == ("a", "d", "a")  # 4 AS more
    assert order(fighter(spd=18), fighter()) == ("a", "d")  # 3 is not enough
    assert order(fighter(), fighter(spd=19)) == ("a", "d", "d")


@pytest.mark.parametrize(("hp", "expected"), [(20, ("d", "a", "a")), (21, ("a", "d", "a"))])
def test_vantage_strikes_first_at_half_hp_or_less(hp, expected):
    assert order(fighter(spd=19), fighter(hp=hp, effects=[ability(VANTAGE)])) == expected


@pytest.mark.parametrize(("hp", "expected"), [(20, ("a", "a", "d")), (21, ("a", "d", "a"))])
def test_desperation_strikes_again_before_the_counter_at_half_hp_or_less(hp, expected):
    assert order(fighter(spd=19, hp=hp, effects=[ability(DESPERATION)]), fighter()) == expected


def test_desperation_needs_the_speed_to_strike_twice():
    assert order(fighter(hp=10, effects=[ability(DESPERATION)]), fighter()) == ("a", "d")


def test_vantage_and_desperation_together():
    a = fighter(spd=19, hp=10, effects=[ability(DESPERATION)])
    assert order(a, fighter(hp=10, effects=[ability(VANTAGE)])) == ("d", "a", "a")


@pytest.mark.parametrize(("hp", "expected"), [(20, ("a", "d", "d")), (19, ("a", "d"))])
def test_quick_riposte_counters_twice_at_half_hp_or_more(hp, expected):
    assert order(fighter(), fighter(hp=hp, effects=[ability(QUICK_RIPOSTE)])) == expected


def test_a_defender_that_cant_reach_doesnt_counter():
    a, d = fighter(spd=19), fighter()
    fc = forecast_from(a, arm(), d, None, fight_stats(a, arm(), d, None, 1))
    assert fc.defender is None and fc.order == ("a", "a")
    bow = arm(BOW, low=2, high=2)
    fc = forecast_from(a, arm(), d, bow, fight_stats(a, arm(), d, bow, 1))
    assert fc.defender is None and fc.order == ("a", "a")


# --- ranges ----------------------------------------------------------------------------------------------------------


def test_close_counter_lets_a_bow_answer_from_one_tile_but_not_attack():
    bow = arm(BOW, low=2, high=2)
    archer = fighter(effects=[ability(CLOSE_COUNTER)])
    assert in_range(archer, bow, 1, counter=True)
    assert not in_range(archer, bow, 1)  # attacking from one tile still isn't possible
    assert not in_range(fighter(), bow, 1, counter=True)
    assert fight_stats(fighter(), arm(), archer, bow, 1)[2]  # so it counters an adjacent attacker


def test_bowrange_adds_to_physical_bows_only():
    longer = fighter(effects=[effect(ALWAYS, {BOW_RANGE: 1})])
    assert max_range(longer, arm(BOW, low=2, high=2)) == 3
    assert max_range(longer, arm(BOW, low=2, high=2, flags=MAGIC_FLAG)) == 2  # a magic bow
    assert max_range(longer, arm(SWORD)) == 1
    both = fighter(effects=[effect(ALWAYS, {BOW_RANGE: 1}), effect(ALWAYS, {BOW_RANGE: 2})])
    assert max_range(both, arm(BOW, low=2, high=2)) == 5
    assert in_range(longer, arm(BOW, low=2, high=2), 3) and not in_range(fighter(), arm(BOW, low=2, high=2), 3)


def test_an_unknown_range_reads_as_one_to_two():
    """The Sword of the Creator's table says 150; the game shows Rng 1-2."""
    creator = arm(SWORD, low=1, high=150)
    assert max_range(fighter(), creator) == 2
    assert in_range(fighter(), creator, 2) and not in_range(fighter(), creator, 3)


# --- conditional ability effects -------------------------------------------------------------------------------------


def stats_with(*effects: Effect, a: Arm | None = None, foe_arm: Arm | None = None, initiating=False, hp=40):
    f = fighter(hp=hp, effects=effects)
    return combat_stats(f, a or arm(), fighter(), foe_arm, initiating=initiating)


BASE = combat_stats(fighter(), arm(), fighter(), None)


def test_a_wielding_effect_needs_its_weapon():
    swordfaire = effect(WIELDING, {ATK: 5}, skill=SWORD)
    assert stats_with(swordfaire).atk == BASE.atk + 5
    assert stats_with(swordfaire, a=arm(LANCE)).atk == BASE.atk
    # Without a skill byte the weapon type is in arg1 instead.
    by_arg = effect(WIELDING, {CRIT: 10}, arg1=LANCE)
    assert stats_with(by_arg, a=arm(LANCE)).crit == BASE.crit + 10
    assert stats_with(by_arg).crit == BASE.crit
    # A stat it raises counts in the fight (Str +3: Atk +3).
    assert stats_with(effect(WIELDING, {STR: 3}, skill=SWORD)).atk == BASE.atk + 3


def test_a_blow_counts_only_when_attacking():
    darting = effect(INITIATING, {BLOW_SPD: 6})
    assert stats_with(darting, initiating=True).attack_speed == BASE.attack_speed + 6
    assert stats_with(darting).attack_speed == BASE.attack_speed


@pytest.mark.parametrize(("hp", "applies"), [(40, True), (39, False)])
def test_a_full_hp_effect_needs_full_hp(hp, applies):
    confident = effect(HP_AT_MOST, {HIT: 15}, arg1=100)
    assert stats_with(confident, hp=hp).hit == BASE.hit + (15 if applies else 0)


@pytest.mark.parametrize(("hp", "applies"), [(10, True), (11, False)])
def test_a_defiant_effect_needs_hp_at_or_below_its_percentage(hp, applies):
    defiant = effect(HP_AT_MOST, {AVO: 10}, arg1=25)  # 25% of 40 HP: 10
    assert stats_with(defiant, hp=hp).avo == BASE.avo + (10 if applies else 0)


def test_a_breaker_needs_its_weapon_against_the_foe_s():
    swordbreaker = effect(BREAKER, {HIT: 20, AVO: 20}, arg1=LANCE, arg2=SWORD)  # wielding a lance against a sword
    s = stats_with(swordbreaker, a=arm(LANCE), foe_arm=arm(SWORD))
    assert (s.hit, s.avo) == (BASE.hit + 20, BASE.avo + 20)
    assert stats_with(swordbreaker, a=arm(SWORD), foe_arm=arm(SWORD)).hit == BASE.hit  # not with its weapon
    assert stats_with(swordbreaker, a=arm(LANCE), foe_arm=arm(LANCE)).hit == BASE.hit  # not against another
    assert stats_with(swordbreaker, a=arm(LANCE), foe_arm=None).hit == BASE.hit  # nor against a foe without one


def test_a_magic_breaker_answers_any_magic():
    tomebreaker = effect(BREAKER, {HIT: 20}, arg1=BOW, arg2=ANY_MAGIC)
    bow = arm(BOW, low=2, high=2)
    assert stats_with(tomebreaker, a=bow, foe_arm=arm(REASON, spell=True)).hit == BASE.hit + 20
    assert stats_with(tomebreaker, a=bow, foe_arm=arm(SWORD, flags=MAGIC_FLAG)).hit == BASE.hit + 20  # a magic sword
    assert stats_with(tomebreaker, a=bow, foe_arm=arm(SWORD)).hit == BASE.hit
    # Past the weapon types, any weapon of its own will do.
    any_own = effect(BREAKER, {AVO: 5}, arg1=DARK + 1, arg2=SWORD)
    assert stats_with(any_own, a=arm(LANCE), foe_arm=arm(SWORD)).avo == BASE.avo + 5


def test_an_always_stat_ability_is_not_counted_twice():
    """Fighter.stats already holds "always" stat abilities (Fighter.from_unit adds them); combat_stats adds only their
    combat numbers."""
    strength_plus = effect(ALWAYS, {STR: 2, AVO: 10})
    s = stats_with(strength_plus)
    assert (s.atk, s.avo) == (BASE.atk, BASE.avo + 10)


def test_crit_avoid_is_luck_plus_its_bonus():
    assert stats_with(effect(ALWAYS, {CRIT_AVO: 10})).crit_avo == STATS["lck"] + 10


def test_a_speed_bonus_while_wielding_changes_the_attack_speed():
    assert stats_with(effect(WIELDING, {SPD: 2}, skill=SWORD)).attack_speed == BASE.attack_speed + 2


# --- linked attacks --------------------------------------------------------------------------------------------------

NAMES = SimpleNamespace(names={0: "Byleth (M)", 1: "Edelgard", 2: "Caspar", 3: "Linhardt"})


@pytest.fixture
def supports(monkeypatch):
    pairs = {
        frozenset(("Byleth (M)", "Edelgard")): ("C", "B", "A", "S"),
        frozenset(("Byleth (M)", "Caspar")): ("C", "B"),
    }
    monkeypatch.setattr(combat, "support_pairs", lambda: pairs)


def options(*allies: int) -> dict[tuple[int, int], float]:
    found = link_options(fighter(0), [fighter(c) for c in allies], NAMES)
    assert all(link.hit == link.avo for link, _ in found)  # Hit and Avo always go up together
    return {(link.atk, link.hit): p for link, p in found}


def test_no_ally_or_a_pair_that_cant_support_adds_nothing(supports):
    assert options() == {(0, 0): 1.0}
    assert options(3) == {(0, 0): 1.0}


def test_a_pair_s_bonus_is_weighed_over_the_ranks_it_can_reach(supports):
    # Caspar can reach C and B: no support 0.35, C 0.30, B 0.15 of 0.80. No Might: not a bonded pair.
    assert options(2) == pytest.approx({(0, 3): 0.35 / 0.8, (0, 5): 0.30 / 0.8, (0, 7): 0.15 / 0.8})


def test_a_bonded_pair_adds_might_too(supports):
    assert options(1) == pytest.approx({(0, 3): 0.35, (1, 5): 0.30, (2, 7): 0.15, (3, 10): 0.15, (5, 15): 0.05})


def test_several_allies_add_up(supports):
    both = options(1, 2, 3)
    assert sum(both.values()) == pytest.approx(1)
    assert both[(5, 22)] == pytest.approx(0.05 * 0.15 / 0.8)  # S with Edelgard and B with Caspar
    assert both[(0, 6)] == pytest.approx(0.35 * 0.35 / 0.8)  # no support with either
    assert min(hit for _, hit in both) == 6 and max(atk for atk, _ in both) == 5


def test_a_link_changes_the_forecast():
    a, d = fighter(), fighter()
    stats = fight_stats(a, arm(), d, arm(), 1)
    plain = forecast_from(a, arm(), d, arm(), stats)
    linked = forecast_from(a, arm(), d, arm(), stats, Link(atk=2, hit=10, avo=10))
    assert linked.attacker.mt == plain.attacker.mt + 2
    assert linked.attacker.hit == min(100, plain.attacker.hit + 10)
    assert linked.defender.hit == max(0, plain.defender.hit - 10)  # the link's Avo comes off the counter
