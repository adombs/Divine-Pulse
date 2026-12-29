"""Pure effective-BST setup values (the UI works out the numbers)."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Annotated, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, field_validator

EbstType = Literal["auto", "physical", "magical", "flex"]
OtherKey = Literal["hp", "mv", "dex", "spd", "lck", "cha"]
OTHER_KEYS: tuple[str, ...] = ("hp", "mv", "dex", "spd", "lck", "cha")
DEFAULT_OTHER_KEYS: tuple[str, ...] = ("hp", "spd")
MultiplierKey = Literal["str", "mag", "def", "res", "hp", "mv", "dex", "spd", "lck", "cha", "off_flex", "def_flex"]
Multiplier = Annotated[float, Field(ge=0, allow_inf_nan=False)]
MULTIPLIER_KEYS: tuple[str, ...] = get_args(MultiplierKey)


def ordered_multipliers(multipliers: Mapping[str, float]) -> dict[str, float]:
    """One canonical order, keeping only those that change something (a missing multiplier is 1)."""
    return {key: multipliers[key] for key in MULTIPLIER_KEYS if multipliers.get(key, 1) != 1}


def ordered_others(stats: Iterable[str]) -> list[str]:
    chosen = set(stats)
    return [key for key in OTHER_KEYS if key in chosen]


class EbstConfig(BaseModel):
    """How offense, defense, and the individually toggled stats contribute to eBST."""

    model_config = ConfigDict(extra="forbid", validate_assignment=True)

    offense: EbstType = "auto"
    defense: EbstType = "auto"
    stats: list[OtherKey] = Field(default_factory=lambda: list(DEFAULT_OTHER_KEYS))

    multipliers: dict[MultiplierKey, Multiplier] = Field(default_factory=dict)

    @field_validator("multipliers")
    @classmethod
    def _canonical_multipliers(cls, multipliers: dict[str, float]) -> dict[str, float]:
        return ordered_multipliers(multipliers)

    @field_validator("stats")
    @classmethod
    def _canonical_stats(cls, stats: list[OtherKey]) -> list[OtherKey]:
        # Domain configurations accept only supported keys and keep one canonical order.
        return ordered_others(stats)


class EbstBackup(BaseModel):
    """A run's eBST default and each unit's own setup, as they stood before Apply to all units replaced them."""

    model_config = ConfigDict(extra="forbid")

    default: EbstConfig
    units: dict[str, EbstConfig] = Field(default_factory=dict)
