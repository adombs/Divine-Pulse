"""The run's support points, as the game holds them.

270 u16 counters, one per row of the game's support table (fixed_persondata.bin section 10) in the table's own order,
the last one unused. The importer keeps each pair's row (data/supports.json `row`); an import from before it did gives
no points. The rank follows from the points (frontend/src/supportProgress.ts), so only they are read.
"""

from __future__ import annotations

import logging
import struct
from functools import lru_cache

from ..domain.supports import SupportPoints
from ..infrastructure import game_tables
from ..infrastructure.game_assets import GameAssetError

log = logging.getLogger(__name__)

SUPPORT_ROWS = 270
SUPPORT_POINTS_SIZE = SUPPORT_ROWS * 2
# The points stop just above a rank's threshold (100, 300, 600) until its conversation is seen. Anything far beyond the
# last one means the counters aren't where they were expected, and then none of them can be trusted.
MAX_POINTS = 2000


def pairs_by_row() -> dict[int, tuple[int, int]]:
    """The imported support pairs' character IDs by row; empty when the import doesn't hold the rows."""
    return _pairs_by_row(game_tables.generation())


@lru_cache(maxsize=2)
def _pairs_by_row(_generation: tuple) -> dict[int, tuple[int, int]]:
    try:
        source = game_tables.game_assets().json("data/supports.json") or {}
    except GameAssetError:  # a damaged table costs the support points, never the roster read with them
        return {}
    found = {}
    for pair in source.get("pairs", []):
        row = pair.get("row")
        if type(row) is int and 0 <= row < SUPPORT_ROWS:
            found[row] = (pair["a"], pair["b"])
    return found


def decode_support_points(data: bytes, pairs: dict[int, tuple[int, int]]) -> list[SupportPoints] | None:
    """The pairs that have points, in the table's order. None when they can't be told: not read, no rows in the import,
    or numbers no support can have."""
    if len(data) != SUPPORT_POINTS_SIZE or not pairs:
        return None
    points = struct.unpack(f"<{SUPPORT_ROWS}H", data)
    if max(points[row] for row in pairs) > MAX_POINTS:
        log.warning("The support points don't look like support points: left as they were")
        return None
    return [SupportPoints(a=a, b=b, points=points[row]) for row, (a, b) in sorted(pairs.items()) if points[row]]
