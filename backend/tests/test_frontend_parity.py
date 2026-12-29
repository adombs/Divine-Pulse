"""The frontend repeats a few of the backend's rules so it can check while the player types or before it saves. These
tests read the frontend's copies and compare them with the backend's, so the two can't drift apart unnoticed."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.domain.units import MARK_COLORS, MARK_SHAPES, MAX_MARKS
from app.interface.inputs import RunName

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"


def _source(name: str) -> str:
    return (FRONTEND / name).read_text(encoding="utf-8")


def _string_list(source: str, constant: str) -> tuple[str, ...]:
    match = re.search(rf"export const {constant} = \[([^\]]*)\]", source)
    assert match, f"{constant} not found"
    return tuple(re.findall(r'"([^"]*)"', match.group(1)))


def _number(source: str, pattern: str) -> int:
    match = re.search(pattern, source)
    assert match, f"{pattern} not found"
    return int(match.group(1))


def test_roster_marks_match():
    marks = _source("marks.ts")
    assert _string_list(marks, "MARK_SHAPES") == MARK_SHAPES
    assert _string_list(marks, "MARK_COLORS") == MARK_COLORS
    assert _number(marks, r"export const MAX_MARKS = (\d+);") == MAX_MARKS


def test_run_name_length_matches():
    limit = _number(_source("validation.ts"), r"runName: (\d+)")
    RunName(name="x" * limit)
    with pytest.raises(ValidationError):
        RunName(name="x" * (limit + 1))
