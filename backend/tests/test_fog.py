"""Fog of war: which tiles are lit and which other units hide in the fog (gamemem/fog.py)."""

from __future__ import annotations

from dataclasses import replace

from app.domain.combat import BattleUnit
from app.gamemem.fog import FOG_SCENARIOS, fogged, lit_tiles, sight

MAGDRED = 3


def unit(x, y, team=0, slot=0, hp=30, **kw):
    return BattleUnit(0, team == 0, 10, 0, {"hp": 30}, hp=hp, x=x, y=y, team=team, slot=slot, **kw)


def torch(u, turns):
    return replace(u, statuses=frozenset({5}), torch_turns=turns)


# The Magdred Ambush, turn 2, as seen live: Byleth lit a Torch that turn, Hilda the turn before; two Church Soldiers
# (allies) stand with the army. The lit tiles the game drew, '#' (25 x 20).
LIVE_UNITS = [
    torch(unit(15, 14), 3),  # Byleth
    torch(unit(21, 10), 2),  # Hilda
    *(unit(x, y) for x, y in [(20, 15), (22, 10), (21, 11), (20, 14), (17, 17), (23, 10), (20, 16), (18, 16)]),
    unit(18, 15, team=2),
    unit(19, 16, team=2),
]
LIVE_LIT = """
.........................
.........................
.........................
.........................
.....................#...
....................###..
...................#####.
...............#..#######
..............###########
.............############
............#############
...........##############
..........###############
.........################
........################.
.........##############..
..........#############..
...........###########...
............#########....
.............#####.......
""".split()


def test_the_lit_tiles_are_those_in_sight_of_your_units_and_allies_as_seen_live():
    expected = {(x, y) for y, row in enumerate(LIVE_LIT) for x, c in enumerate(row) if c == "#"}
    lit = {(x, y) for x, y in lit_tiles(LIVE_UNITS) if x < 25 and y < 20}
    assert lit == expected


def test_a_torch_adds_sight_that_fades_each_turn():
    assert sight(unit(0, 0)) == 2
    assert [sight(torch(unit(0, 0), n)) for n in (3, 2, 1)] == [7, 6, 5]
    # Burnt out (no turns left) or the byte without the status: plain sight.
    assert sight(torch(unit(0, 0), 0)) == 2
    assert sight(replace(unit(0, 0), torch_turns=3)) == 2


def test_sight_is_counted_in_steps_across_and_down():
    lit = lit_tiles([unit(5, 5)])
    assert (7, 5) in lit and (6, 6) in lit and (5, 3) in lit
    assert (7, 6) not in lit and (8, 5) not in lit


def test_enemies_and_units_off_the_map_or_fallen_light_nothing():
    assert lit_tiles([unit(5, 5, team=1), unit(5, 5, team=3)]) == set()
    assert lit_tiles([replace(unit(5, 5), off_map=True), unit(5, 5, hp=0)]) == set()


def test_enemies_out_of_sight_are_fogged_only_in_a_battle_with_fog():
    near = unit(14, 14, team=1, slot=10)  # beside Byleth
    far = unit(1, 1, team=1, slot=11)
    third = unit(2, 1, team=3, slot=12)
    ally = unit(0, 19, team=2, slot=13)  # allies always show (and see)
    gone = unit(3, 1, team=1, slot=14, hp=0)  # fell where it stood: not hiding
    waiting = replace(unit(4, 1, team=1, slot=15), off_map=True)  # a reinforcement still to come: off the map anyway
    units = [*LIVE_UNITS, near, far, third, ally, gone, waiting]
    assert fogged(units, MAGDRED) == {11, 12}
    assert fogged(units, 64) == frozenset()
    assert fogged(units, None) == frozenset()
    assert MAGDRED in FOG_SCENARIOS
