"""Playthrough value model."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .calendar import CalendarState
from .ebst import EbstConfig
from .saves import SaveLineage
from .supports import SupportPoints
from .units import Unit, UnitPlan, now


class Rule(BaseModel):
    """One self-imposed rule of a run (No Divine Pulse, Classic, a rule of the player's own): a short name and, if
    wanted, what it means."""

    name: str
    description: str = ""
    # Which check judges the rule against the run's recorded battles (a RuleCheckId), "none" for never; without
    # one, as in rules saved before checks had ids, a rule is checked when its name is a suggested rule's.
    check: str | None = None


# The checks a rule can pick (frontend/src/ruleset.ts `RULE_CHECKS`), and "none" for a rule that is never checked.
RuleCheckId = Literal[
    "none", "divine-pulse", "auxiliary", "battalions", "low-man", "byleth-solo", "flying", "reclassing", "house-only", "lord-fall", "nuzlocke"
]

# How many rules a ruleset holds, and how long a rule's name and description may be.
MAX_RULES = 40
RULE_NAME_LEN = 60
RULE_DESCRIPTION_LEN = 280

# How many tags a run carries (Maddening, Ironman, Blind, one of the player's own), and how long each may be.
MAX_TAGS = 6
TAG_LEN = 24


def clean_tags(tags: list[str]) -> list[str]:
    """A run's tags as kept: whitespace collapsed, blanks dropped, the first spelling kept of tags that differ only in
    case, at most MAX_TAGS. How long a tag may be is checked where tags come in (interface/inputs.py)."""
    kept: list[str] = []
    seen: set[str] = set()
    for tag in tags:
        tag = " ".join(tag.split())
        if tag and tag.casefold() not in seen:
            seen.add(tag.casefold())
            kept.append(tag)
    return kept[:MAX_TAGS]


class RosterSnapshot(BaseModel):
    """A run's roster at one moment: every unit with everything the run holds for it, plans included."""

    at: datetime = Field(default_factory=now)
    units: dict[str, Unit] = Field(default_factory=dict)


class Run(BaseModel):
    schema_version: Literal[1] = 1
    id: str
    name: str
    created_at: datetime = Field(default_factory=now)
    updated_at: datetime = Field(default_factory=now)
    units: dict[str, Unit] = Field(default_factory=dict)
    ebst_default: EbstConfig = Field(default_factory=EbstConfig)
    route: str | None = None
    # The run's self-imposed rules, in the order the player put them.
    ruleset: list[Rule] = Field(default_factory=list)
    # Short labels the player gives the run (clean_tags), to find and group runs; runs saved before tags have none.
    tags: list[str] = Field(default_factory=list)
    # Plans for characters not on the roster yet, by Characters page key; a unit that joins under that key takes its plan.
    plans: dict[str, UnitPlan] = Field(default_factory=dict)
    # The date and Byleth's professor level, as last read from the game; None until they are read.
    calendar: CalendarState | None = None
    # The support points of every pair that has any, as last read from the game; None until they are read.
    supports: list[SupportPoints] | None = None
    # The game saves synced with this run, to recognise them when the game loads one (saves.py).
    saves: SaveLineage = Field(default_factory=SaveLineage)
    # The roster as it stood before the run was last synced with a save it wasn't following (a save new to the run,
    # or an older one rolled back to), so that roster isn't lost.
    roster_snapshot: RosterSnapshot | None = None


def snapshot_roster(units: dict[str, Unit]) -> dict[str, Unit]:
    """A copy of a roster that later changes to the run never reach: how a battle's roster stood when it began, and a
    run's before a sync replaced it."""
    return {key: unit.model_copy(deep=True) for key, unit in units.items()}


# The game's scenario ids for main-story chapters (the prologue to the last chapter of every route), as in
# frontend/src/components/battle/scenarios.ts; paralogues, auxiliary battles and Cindered Shadows come after.
MAIN_SCENARIOS = range(0, 38)


class ChapterRef(BaseModel):
    """A main-story battle: the game's scenario id and the battle's name ("" until read)."""

    scenario: int
    name: str = ""


class BestUnit(BaseModel):
    """The run's best unit (see best_unit.py), with what it takes to draw its sprite."""

    key: str
    name: str
    class_id: int | None = None
    character: int | None = None
    female: bool = False
    look: str | None = None
    score: int = 0  # its run score


class DeletedRun(BaseModel):
    """A run in runs/deleted/ that can be brought back; `entry` names its file there."""

    entry: str
    name: str
    deleted_at: datetime
    unit_count: int
    battle_count: int = 0


class RunSummary(BaseModel):
    id: str
    name: str
    unit_count: int
    created_at: datetime
    updated_at: datetime
    route: str | None = None
    tags: list[str] = Field(default_factory=list)
    battle_count: int = 0
    last_chapter: ChapterRef | None = None
    best_unit: BestUnit | None = None
    calendar: CalendarState | None = None
