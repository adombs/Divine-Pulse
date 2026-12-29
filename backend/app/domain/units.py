"""Authoritative unit and skill value models."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .ebst import (
    DEFAULT_OTHER_KEYS, EbstConfig, EbstType, Multiplier, MultiplierKey, OtherKey, ordered_others,
)
from .inventory import InventoryItem

STAT_KEYS = ("str", "mag", "dex", "spd", "lck", "def", "res", "cha")
VALUE_KEYS = ("hp", "mv", *STAT_KEYS)
ValueKey = Literal["hp", "mv", "str", "mag", "dex", "spd", "lck", "def", "res", "cha"]
SkillKey = Literal[
    "sword", "lance", "axe", "bow", "brawling", "reason", "faith", "authority", "heavy_armor", "riding", "flying"
]
# Fire Emblem Awakening's weapon types, in the game's order.
WeaponKey = Literal["sword", "lance", "axe", "bow", "tome", "staff"]
# A Roster mark: one of five shapes in one of five colors (the Roster's Mark menu).
MARK_SHAPES = ("circle", "square", "triangle", "diamond", "star")
MARK_COLORS = ("red", "gold", "green", "blue", "violet")
UnitMark = Annotated[str, StringConstraints(pattern=rf"^({'|'.join(MARK_SHAPES)})-({'|'.join(MARK_COLORS)})$")]
# The most marks one unit can wear.
MAX_MARKS = 5
SkillRank = Literal["E", "E+", "D", "D+", "C", "C+", "B", "B+", "A", "A+", "S", "S+"]


def now() -> datetime:
    return datetime.now(timezone.utc)


def unit_key(name: str) -> str:
    """Normalized storage key, distinct from a game's character ID."""
    return " ".join(name.lower().split())


class SkillProgress(BaseModel):
    """Current progress decoded from the game's skill-rank (or weapon-rank) fields."""

    rank: SkillRank
    # The decoder bounds this to the memory field width; stored domain data retains any nonnegative value.
    exp: int = Field(ge=0)


# Byleth's green-haired state is retained after chapter 10 (scenario 10). Chapter 11's Holy Tomb battle is already
# after the Sothis merge. The game has two looks (persondata portraits 0/1 and 71/72; Part II reuses green).
SOTHIS_SCENARIO = 10
LAST_MAIN_SCENARIO = 37  # paralogues, auxiliary battles and Cindered Shadows come after


def byleth_look(scenario: int | None, in_battle: bool = False) -> Literal["dark", "green"] | None:
    """Byleth's hair for the story's scenario id: "dark" until the merge, "green" after it; None when the scenario isn't
    known. The game keeps the id of the last battle fought, so after scenario 10 the saved look switches to green.
    During scenario 10 (`in_battle`) the cutscene transition isn't tracked. Scenario 11 is always green. Only
    main-story scenarios count: a paralogue can come before the merge, and the game keeps its id too."""
    if scenario is None or not 0 <= scenario <= LAST_MAIN_SCENARIO:
        return None
    return "green" if scenario > SOTHIS_SCENARIO or (scenario == SOTHIS_SCENARIO and not in_battle) else "dark"


class Death(BaseModel):
    """Where a unit died (domain/deaths.py): the battle and the step of its log where it fell. All empty when no fall of
    it was recorded (the game marks it dead, or the user did, but no recording has it falling)."""

    battle_id: str | None = None
    battle_name: str = ""  # the battle's map name when it happened
    scenario: int | None = None
    turn: int | None = None
    step: int | None = None  # the "fell" log entry's history position
    t: float | None = None  # and its time (seconds since the battle started)
    by: str | None = None  # the name of who caused it, if known
    manual: bool = False  # marked dead by the user
    at: datetime = Field(default_factory=now)


PLAN_LIST_MAX = 30
PLAN_NAME_LEN = 100
PLAN_NOTES_LEN = 20000
# What a unit can have equipped at once: the plan holds no more.
PLAN_ARTS_MAX = 3
PLAN_ABILITIES_MAX = 5
PLAN_EQUIPMENT_MAX = 6
SupportRank = Literal["C", "B", "A", "A+", "S"]


class PlanSupport(BaseModel):
    """A support the player plans for the unit: the partner (a character's Archive key) and the rank to reach."""

    partner: str = Field(min_length=1, max_length=PLAN_NAME_LEN)
    rank: SupportRank = "A"


class UnitPlan(BaseModel):
    """What the player plans for a unit (the Roster's Planner): names as the Archive spells them, and free notes."""

    classes: list[str] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    skills: dict[SkillKey, SkillRank] = Field(default_factory=dict)
    arts: list[str] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    abilities: list[str] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    equipment: list[str] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    battalion: str = Field(default="", max_length=PLAN_NAME_LEN)
    supports: list[PlanSupport] = Field(default_factory=list, max_length=PLAN_LIST_MAX)
    # Plain text with links to the Archive written as @[label](kind:id).
    notes: str = Field(default="", max_length=PLAN_NOTES_LEN)


class Unit(BaseModel):
    model_config = ConfigDict(validate_assignment=True)

    name: str = Field(min_length=1)
    full_name: str = ""
    class_name: str = ""
    gender: str = ""
    displayed: dict[ValueKey, int] = Field(default_factory=lambda: {key: 0 for key in VALUE_KEYS})
    bonuses: dict[ValueKey, int] = Field(default_factory=dict)
    manual_bonuses: dict[ValueKey, int] = Field(default_factory=dict)
    blue: list[ValueKey] = Field(default_factory=list)
    personal_ability: str = ""
    abilities: list[str] = Field(default_factory=list)
    accessory: str | None = None
    combat_arts: list[str] = Field(default_factory=list)
    inventory: list[InventoryItem] = Field(default_factory=list)
    learned_abilities: list[str] = Field(default_factory=list)
    learned_arts: list[str] = Field(default_factory=list)
    battalion: str = ""
    # The battalion's ID in the import: distinguishes duplicate names and survives language changes.
    battalion_id: int | None = Field(default=None, ge=0, le=255)
    # Its runtime state as last read; None when not read (older runs, or no battalion):
    # cumulative experience (level = exp // 100 + 1), endurance left, and gambit uses left during a battle (None
    # between battles, when the game has refilled them).
    battalion_exp: int | None = Field(default=None, ge=0, le=400)
    battalion_endurance: int | None = Field(default=None, ge=0)
    gambit_uses: int | None = Field(default=None, ge=0)
    skills: dict[SkillKey, SkillProgress] = Field(default_factory=dict)
    # Level and the experience towards the next, and the ranks of the weapons its class uses (Awakening runs; None and
    # empty until read, and for Three Houses, whose levels are kept with its battles).
    level: int | None = Field(default=None, ge=1, le=99)
    exp: int | None = Field(default=None, ge=0, le=99)
    weapon_ranks: dict[WeaponKey, SkillProgress] = Field(default_factory=dict)
    # Classes the unit has mastered, read from the game (None until read: older runs; [] when it has mastered none).
    mastered_classes: list[str] | None = None
    source: Literal["scan", "memory", "manual"] = "manual"
    game_id: int | None = Field(default=None, ge=0)
    updated_at: datetime = Field(default_factory=now)
    ebst_offense: EbstType = "auto"
    ebst_defense: EbstType = "auto"
    ebst_stats: list[OtherKey] = Field(default_factory=lambda: list(DEFAULT_OTHER_KEYS))
    ebst_multipliers: dict[MultiplierKey, Multiplier] = Field(default_factory=dict)
    # Byleth's hair as the game has it now: "dark" or "green" (from the Sothis merge on); None until read from memory.
    look: Literal["dark", "green"] | None = None
    # Byleth's birthday as the player set it ("3/5", month/day); None for everyone else, and until read from memory.
    birthday: str | None = None
    # Dead (Classic mode, from the game's own flag, or marked by hand): where it fell. None while alive. Older runs load
    # with None.
    death: Death | None = None
    # Whether the game has the unit in the army (its roster slot's in-army flag) as of the last complete read between
    # battles (domain/membership.py). A unit that left alive keeps everything stored on it, off the Roster, and comes
    # back with it all. Older runs, and units with no game ID, load as True.
    in_army: bool = True
    # The player's plan for the unit (never read from the game).
    plan: UnitPlan = Field(default_factory=UnitPlan)
    # The player's marks beside the unit's name on the Roster, "<shape>-<color>" ("star-gold"), in the order they were
    # put on: at most MAX_MARKS, no two alike. Never read from the game. Older runs load with none.
    marks: list[UnitMark] = Field(default_factory=list, max_length=MAX_MARKS)

    def ebst_config(self) -> EbstConfig:
        return EbstConfig(
            offense=self.ebst_offense, defense=self.ebst_defense, stats=ordered_others(self.ebst_stats),
            multipliers=dict(self.ebst_multipliers),
        )

    def effective_bonus(self, key: str) -> int:
        return self.manual_bonuses.get(key, self.bonuses.get(key, 0))

    def base(self) -> dict[str, int]:
        return {key: self.displayed.get(key, 0) - self.effective_bonus(key) for key in VALUE_KEYS}


__all__ = [
    "Death",
    "SkillKey",
    "SkillProgress",
    "SkillRank",
    "STAT_KEYS",
    "Unit",
    "PlanSupport",
    "MAX_MARKS",
    "UnitMark",
    "UnitPlan",
    "VALUE_KEYS",
    "WeaponKey",
    "byleth_look",
    "ValueKey",
    "now",
    "unit_key",
]
