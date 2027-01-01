"""The shelf of builds: plans kept under a name, for any unit in any run."""

from __future__ import annotations

from pydantic import BaseModel, Field

from .units import UnitPlan

BUILD_NAME_LEN = 60
BUILDS_MAX = 200
BUILD_ID = r"[0-9a-f]{32}"


class Build(BaseModel):
    id: str = Field(pattern=f"^{BUILD_ID}$")
    name: str = Field(min_length=1, max_length=BUILD_NAME_LEN)
    plan: UnitPlan


def carried(plan: UnitPlan) -> UnitPlan:
    """What a build takes from a plan: supports and notes belong to a person, so they stay behind."""
    return plan.model_copy(deep=True, update={"supports": [], "notes": ""})


def is_empty(plan: UnitPlan) -> bool:
    return carried(plan) == UnitPlan()
