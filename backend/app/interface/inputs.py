"""Request bodies: everything the API accepts from outside, validated in one place.

Every body rejects unknown fields, text is cleaned (control characters dropped, whitespace collapsed) and
length-limited, and numbers are range-checked.
"""

from __future__ import annotations

import unicodedata
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator

from ..domain.battle import MAX_NOTE, BattleBookmark
from ..domain.games import GameId
from ..domain.text import clean_text
from ..domain.settings import DuplicateBattles, MemoryReader, WindowMode
from ..domain.ebst import OTHER_KEYS, EbstConfig, EbstType, Multiplier, MultiplierKey, ordered_others
from ..domain.units import (
    PLAN_ABILITIES_MAX, PLAN_ARTS_MAX, PLAN_EQUIPMENT_MAX, PLAN_LIST_MAX, PLAN_NAME_LEN, PLAN_NOTES_LEN, SkillKey, SkillRank,
    MAX_MARKS, SupportRank, UnitMark,
)
from ..domain.runs import MAX_RULES, MAX_TAGS, RULE_DESCRIPTION_LEN, RULE_NAME_LEN, TAG_LEN, RuleCheckId


def _text(max_len: int, *, required: bool = True, what: str = "This"):
    def check(value: str) -> str:
        value = clean_text(value)
        if required and not value:
            raise ValueError(f"{what} can't be empty")
        if len(value) > max_len:
            raise ValueError(f"{what} must be at most {max_len} characters")
        return value

    return Annotated[str, AfterValidator(check)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class GameNspsIn(Body):
    nsps: list[str] = Field(min_length=1, max_length=64)
    keys: str = Field(min_length=1, max_length=4096)
    keep_dumps: str | None = Field(None, min_length=1, max_length=4096)


class GameDumpIn(Body):
    dump: str = Field(min_length=1)


class RunName(Body):
    name: _text(60, what="Run name")  # type: ignore[valid-type]


class RunTagsIn(Body):
    """A run's tags, all of them: each cleaned like other text; repeats are dropped when kept."""

    tags: list[_text(TAG_LEN, what="A tag")] = Field(max_length=MAX_TAGS)  # type: ignore[valid-type]


class NewRun(RunName):
    # Another run's ID, to start with its ruleset and plans (plans only from a run of the same game).
    copy_from: str | None = None
    game: GameId = "fe3h"


class RuleIn(Body):
    name: _text(RULE_NAME_LEN, what="A rule's name")  # type: ignore[valid-type]
    description: _text(RULE_DESCRIPTION_LEN, required=False, what="A rule's description") = ""  # type: ignore[valid-type]
    check: RuleCheckId | None = None


class RulesetIn(Body):
    """The run's rules, all of them, in order (replacing what was there)."""

    rules: list[RuleIn] = Field(max_length=MAX_RULES)


class DuplicatesResolveIn(Body):
    keep: str = Field(max_length=100)
    discard: list[str] = Field(max_length=1000)


class BookmarksIn(Body):
    bookmarks: list[BattleBookmark] = Field(max_length=500)


class NoteIn(Body):
    note: str = Field(max_length=MAX_NOTE)


class RestoreIn(Body):
    ids: list[str] = Field(max_length=1000)


def _notes(value: str) -> str:
    """Control characters dropped, except line breaks and tabs; every line ending made a line feed."""
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    value = "".join(c for c in value if c in "\n\t" or unicodedata.category(c)[0] != "C")
    if len(value) > PLAN_NOTES_LEN:
        raise ValueError(f"Notes must be at most {PLAN_NOTES_LEN} characters")
    return value


PlanBattalion = _text(PLAN_NAME_LEN, required=False, what="The battalion")
PlanName = _text(PLAN_NAME_LEN, what="A name")


class PlanSupportIn(Body):
    partner: PlanName
    rank: SupportRank = "A"


class PlanIn(Body):
    """A unit's whole plan, replacing the one stored."""

    classes: list[PlanName] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    skills: dict[SkillKey, SkillRank] = Field(default_factory=dict)
    arts: list[PlanName] = Field(default_factory=list, max_length=PLAN_ARTS_MAX)
    abilities: list[PlanName] = Field(default_factory=list, max_length=PLAN_ABILITIES_MAX)
    equipment: list[PlanName] = Field(default_factory=list, max_length=PLAN_EQUIPMENT_MAX)
    battalion: PlanBattalion = ""
    supports: list[PlanSupportIn] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    notes: Annotated[str, AfterValidator(_notes)] = ""

    @field_validator("classes", "arts", "abilities", "equipment")
    @classmethod
    def _unique(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))

    @field_validator("supports")
    @classmethod
    def _one_per_partner(cls, v: list[PlanSupportIn]) -> list[PlanSupportIn]:
        return list({s.partner: s for s in reversed(v)}.values())[::-1]


def _distinct(marks: list[str]) -> list[str]:
    if len(set(marks)) != len(marks):
        raise ValueError("A unit can't wear the same mark twice.")
    return marks


class MarksIn(Body):
    """Each named Roster unit's whole list of marks, replacing its own ([] takes them all off). Units left out keep
    theirs."""

    marks: dict[str, Annotated[list[UnitMark], Field(max_length=MAX_MARKS), AfterValidator(_distinct)]] = Field(
        min_length=1, max_length=1000
    )


class EbstIn(Body):
    """Change a unit's eBST setup. Fields left out keep their current value."""

    offense: EbstType | None = None
    defense: EbstType | None = None
    stats: list[str] | None = Field(None, max_length=len(OTHER_KEYS))
    # Replaces them all; one left out is 1.
    multipliers: dict[MultiplierKey, Multiplier] | None = None

    @field_validator("stats")
    @classmethod
    def _stats(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        bad = [k for k in v if k not in OTHER_KEYS]
        if bad:
            raise ValueError(f"Only HP, Mv, Dex, Spd, Lck and Cha can be toggled (got {', '.join(bad)})")
        return ordered_others(list(dict.fromkeys(v)))

    @model_validator(mode="after")
    def _something(self) -> EbstIn:
        if self.offense is None and self.defense is None and self.stats is None and self.multipliers is None:
            raise ValueError("Give an offense or defense type, or the stats to count")
        return self


class EbstRestoreIn(Body):
    """What Apply to all units replaced (its response's ``previous``), to put back. Units left out keep theirs."""

    default: EbstConfig
    units: dict[Annotated[str, Field(max_length=64)], EbstConfig] = Field(default_factory=dict, max_length=1000)


class SettingsIn(Body):
    max_recordings: int | None = Field(None, ge=0, le=1000)
    window_mode: WindowMode | None = None
    memory_reader: MemoryReader | None = None
    duplicate_battles: DuplicateBattles | None = None
    check_updates: bool | None = None
    launch_with_game: bool | None = None
    save_backups: int | None = Field(None, ge=0, le=100)
    # "" goes back to finding the save folder automatically.
    save_folder: str | None = Field(None, max_length=1024)
    # Emulator programs the player added (full paths); [] removes them all.
    emulator_paths: list[str] | None = Field(None, max_length=20)
    # "" clears the dismissal (None means "not given" and is dropped before saving).
    update_dismissed: str | None = Field(None, max_length=32)


class SaveSnapshotIn(Body):
    """A save folder (its id in GET /save-backups) and, to restore or delete, one of its snapshots."""

    save: str = Field(min_length=1, max_length=512)
    snapshot: str = Field("", max_length=256)


def describe_errors(errors: list[dict]) -> str:
    """Pydantic errors as one readable sentence for the UI."""
    parts = []
    for e in errors:
        loc = [str(p) for p in e.get("loc", ()) if p not in ("body", "query", "path")]
        field = loc[0].replace("_", " ") if loc else ""
        msg = e.get("msg", "invalid").removeprefix("Value error, ")
        if e.get("type") == "extra_forbidden":
            msg = f"unexpected field '{loc[-1] if loc else '?'}'"
            field = ""
        elif e.get("type") == "missing":
            msg = f"{field or 'a value'} is required"
            field = ""
        elif field and not msg[:1].isupper():
            msg = f"{field}: {msg}"
        parts.append(msg)
    text = "; ".join(dict.fromkeys(parts)) or "Invalid request"
    return text[:1].upper() + text[1:] + ("" if text.endswith(".") else ".")
