"""Support points between two characters, as the game counts them."""

from __future__ import annotations

from pydantic import BaseModel


class SupportPoints(BaseModel):
    """One pair's points: `a` and `b` are the game's character IDs, in the order its support table has them."""

    a: int
    b: int
    points: int
