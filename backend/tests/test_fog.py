"""Fog of war: the game's fog flag and lit tiles, and which other units hide in the fog (gamemem/fog.py)."""

from __future__ import annotations

from dataclasses import replace

from app.domain.combat import BattleUnit
from app.gamemem.battle import fields
from app.gamemem.fe3h import GameMemory
from app.gamemem.fog import GRID_BYTES, decode_lit, fogged
from app.system.memory import Region

# The Magdred Ambush, turn 2, read live: the game's lit-tile grid (Byleth had lit a Torch that turn, Hilda the turn
# before), and the lit area the game drew then, '#' (25 x 20; the grid also lights a few tiles past the map's edge).
_LIVE_ROWS = bytes.fromhex(
    "0000000000000000000000000000000000002000000070000000f8000080fc0100c0ff0300e0ff0700f0ff0f00f8ff0700fcff0300feff01"
    "00ffff0000fe7f0000fc7f0000f83f0000f01f0000e0030000c00100008000"
)
LIVE_GRID = _LIVE_ROWS + bytes(GRID_BYTES - len(_LIVE_ROWS))  # the rest: unlit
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


def unit(x, y, team=1, slot=0, hp=30):
    return BattleUnit(0, team == 0, 10, 0, {"hp": 30}, hp=hp, x=x, y=y, team=team, slot=slot)


def test_the_games_grid_is_the_lit_area_it_draws():
    assert len(LIVE_GRID) == GRID_BYTES
    lit = {(x, y) for x, y in decode_lit(LIVE_GRID) if x < 25 and y < 20}
    assert lit == {(x, y) for y, row in enumerate(LIVE_LIT) for x, c in enumerate(row) if c == "#"}


def test_enemies_on_unlit_tiles_are_fogged_while_the_fog_is_up():
    lit = decode_lit(LIVE_GRID)
    units = [
        unit(15, 14, team=0, slot=1),
        unit(14, 14, slot=10),  # in the light
        unit(1, 1, slot=11),
        unit(2, 1, team=3, slot=12),
        unit(0, 19, team=2, slot=13),  # allies always show
        unit(3, 1, slot=14, hp=0),  # fell where it stood: not hiding
        replace(unit(4, 1, slot=15), off_map=True),  # a reinforcement still to come: off the map anyway
    ]
    assert fogged(units, lit) == {11, 12}
    # No fog, or the fog has cleared: nothing is hidden.
    assert fogged(units, None) == frozenset()


class Globals:
    """A game process holding only the global data, at `base`."""

    def __init__(self, base, data):
        self.base, self.data = base, data

    def read(self, address, size):
        at = address - self.base
        return self.data[at : at + size] if 0 <= at and at + size <= len(self.data) else None

    def regions(self):
        return iter([Region(self.base, len(self.data), True)])


def test_the_lit_tiles_are_read_only_while_the_games_fog_flag_is_up():
    f = fields()
    data = bytearray(max(f.fog, f.lit_tiles) + GRID_BYTES)
    data[f.lit_tiles : f.lit_tiles + GRID_BYTES] = LIVE_GRID
    memory = GameMemory()
    memory._process, memory._main, memory._copies = Globals(0x1000 + memory.GLOBALS[0], data), 0x1000, {0: 0}
    assert memory.battle_lit() is None  # flag 0: no fog, or it has cleared (the grid stays as it was)
    data[f.fog] = 1
    assert memory.battle_lit() == decode_lit(LIVE_GRID)
    memory._copies = {}  # outside a battle
    assert memory.battle_lit() is None
