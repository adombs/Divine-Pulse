"""Byleth's professor level and the monastery's calendar, as the game holds them (docs/game-memory.md).

One block of the save data the game keeps in its main program: the professor experience, the date, the activity points
a free day gives, and the part of the story. The level isn't kept: it follows from the experience by the game's own
table (data/professor-levels.json), which an import from before it was extracted doesn't have.
"""

from __future__ import annotations

import struct

from ..domain.calendar import CalendarState, ProfessorLevel
from ..infrastructure import game_tables
from ..infrastructure.game_assets import GameAssetError

CALENDAR_SIZE = 0x18
_EXP, _DAY, _MONTH, _POINTS = 0x00, 0x14, 0x15, 0x16  # u16, u8, u8 (1 = April: the game counts in school years), u8


def professor_levels() -> list[dict]:
    """The levels, lowest first: {level, exp (it starts at), points (a free day gives)}; empty without them."""
    try:
        source = game_tables.game_assets().json("data/professor-levels.json")
    except GameAssetError:  # an older import doesn't list it: the roster is still read, without the calendar
        return []
    return source.get("levels", []) if isinstance(source, dict) else []


def decode_calendar(data: bytes, levels: list[dict]) -> CalendarState | None:
    """The date and the professor level, or None when the block doesn't hold them.

    The block vouches for itself: the activity points it holds are those of the level its experience makes, or of the
    one before it (a level gained since the free day began may not have changed them yet), or 0, before the first free
    day. Anything else means it isn't the calendar, and nothing in it is used."""
    if len(data) != CALENDAR_SIZE or not levels:
        return None
    exp, day, month = struct.unpack_from("<H", data, _EXP)[0], data[_DAY], data[_MONTH]
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None
    at = max((i for i, level in enumerate(levels) if level["exp"] <= exp), default=None)
    if at is None or data[_POINTS] not in (0, *(level["points"] for level in levels[max(at - 1, 0):at + 1])):
        return None
    following = levels[at + 1]["exp"] if at + 1 < len(levels) else None
    return CalendarState(
        month=(month + 2) % 12 + 1, day=day, professor=ProfessorLevel(level=levels[at]["level"], exp=exp, next_at=following),
    )
