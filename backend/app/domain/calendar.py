"""Where a run stands in the school year, and Byleth's professor level."""

from __future__ import annotations

from pydantic import BaseModel


class ProfessorLevel(BaseModel):
    level: str  # "E" to "A+"
    exp: int
    next_at: int | None = None  # the experience the next level starts at; None at the last


class CalendarState(BaseModel):
    month: int  # 1 = January
    day: int
    professor: ProfessorLevel
