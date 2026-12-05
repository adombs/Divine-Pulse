"""Fog of war: which other units are hidden in the fog, from the game's own state (docs/game-memory.md, "Fog of war").

While a battle's fog is up, the game flags it in its global data (battle.BattleFields.fog) and keeps the tiles your
side can see as a grid of bits (battle.BattleFields.lit_tiles): a u32 per row, bit x for tile x. It is the lit area the
game draws, torches included. Enemies and third-army units on unlit tiles are hidden. Once the fog clears (in The
Magdred Ambush, when the Gaspard Commander falls) the flag goes to 0 and everyone shows; the grid stays as it was.
"""

from __future__ import annotations

import struct
from collections.abc import Iterable

from ..domain.combat import BattleUnit

ROWS = 32  # battle maps are at most 32 x 32 tiles
GRID_BYTES = ROWS * 4
HIDING_TEAMS = frozenset({1, 3})  # the enemy and a third army (battle.TEAM); yours and allies always show


def decode_lit(data: bytes) -> frozenset[tuple[int, int]]:
    """The lit tiles (x, y) of the game's grid (GRID_BYTES bytes)."""
    rows = struct.unpack_from(f"<{ROWS}I", data)
    return frozenset((x, y) for y, row in enumerate(rows) for x in range(32) if row >> x & 1)


def fogged(units: Iterable[BattleUnit], lit: frozenset[tuple[int, int]] | None) -> frozenset[int]:
    """The slots of the enemy and third-army units on the map that stand on unlit tiles. `lit`: the tiles your side
    sees while the fog is up; None when it isn't (no fog, or it has cleared): nothing is hidden."""
    if lit is None:
        return frozenset()
    return frozenset(
        u.slot
        for u in units
        if u.team in HIDING_TEAMS
        and not u.off_map
        and u.x is not None
        and u.y is not None
        and (u.hp is None or u.hp > 0)
        and (u.x, u.y) not in lit
    )
