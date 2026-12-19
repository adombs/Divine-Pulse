"""Fight pairing when no pairing explains the reads exactly (gamemem/pairing.py, step 3 of its docstring): healing,
a combat art or a gambit between two reads. The pairings are then ranked by how close their expected damage comes, the
result is marked approximate, and each unit's HP change is shared out between its fights."""

from dataclasses import replace

from test_pairing import (  # noqa: F401 (tables: the synthetic game tables, used by every test here)
    ARMY_SLOT,
    BEFORE,
    FOE_SLOT,
    LANCE,
    ORIGINS,
    OTHER_FOE_SLOT,
    brigand,
    fought,
    mercenary,
    one_fight,
    tables,
)


def test_a_fight_whose_damage_doesnt_add_up_is_still_found_and_marked_approximate():
    # The brigand's strike does 19; the mercenary lost 25 (say, a gambit landed between the reads).
    result = fought(BEFORE, one_fight(attacker_hp_lost=25), origins=ORIGINS)
    assert not result.exact
    [fight] = result.fights
    assert (fight.attacker, fight.defender) == (ARMY_SLOT, FOE_SLOT)
    # With one fight each, the HP each side lost is all of it.
    assert (fight.attacker_lost, fight.defender_lost, fight.defeated) == (25, 20, None)
    assert 0.5 < fight.confidence < 1


def test_a_unit_that_fell_is_credited_in_an_approximate_pairing_too():
    # The brigand, on 20 HP, fell to the mercenary, who lost 25. The mercenary starting it would have killed the
    # brigand with its first strike (20 damage) and lost nothing, so the brigand must have attacked and fallen to the
    # counter, even though the mercenary is the one that moved.
    before = [mercenary(), brigand(hp=20)]
    after = [mercenary(hp=41 - 25, uses=39, combats=1, victories=1), replace(brigand(hp=0, uses=39, combats=1), hp=0)]
    result = fought(before, after, origins=ORIGINS)
    assert not result.exact
    [fight] = result.fights
    assert (fight.attacker, fight.defender, fight.defeated) == (FOE_SLOT, ARMY_SLOT, FOE_SLOT)
    assert (fight.attacker_lost, fight.defender_lost) == (20, 25)
    assert fight.confidence > 0.8


def test_hp_lost_over_two_fights_is_shared_out_between_them():
    # The mercenary fought both brigands and lost 30 in all, where their strikes would have done 38: the 30 is shared
    # out by each fight's expected damage, so the fights add up to what was read.
    second = brigand(slot=OTHER_FOE_SLOT, x=5, y=6)
    before = [replace(mercenary(), hp=60), brigand(), second]
    after = [
        replace(mercenary(uses=38, combats=2), hp=30),
        brigand(hp=10, uses=39, combats=1),
        replace(second, combats=1, items=((LANCE, 39),), hp=10),
    ]
    result = fought(before, after)
    assert not result.exact and len(result.fights) == 2
    lost = {f.defender if f.attacker == ARMY_SLOT else f.attacker: f for f in result.fights}
    assert set(lost) == {FOE_SLOT, OTHER_FOE_SLOT}
    mercenary_lost = [f.attacker_lost if f.attacker == ARMY_SLOT else f.defender_lost for f in result.fights]
    foes_lost = [f.defender_lost if f.attacker == ARMY_SLOT else f.attacker_lost for f in result.fights]
    assert sum(mercenary_lost) == 30 and sorted(mercenary_lost) == [15, 15]
    assert foes_lost == [20, 20]
    assert all(f.defeated is None for f in result.fights)
