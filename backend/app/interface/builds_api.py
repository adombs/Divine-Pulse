"""The Planner's shelf of builds: /api/builds."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Path, Request
from pydantic import BaseModel, ValidationError

from ..domain.builds import BUILD_ID, BUILD_NAME_LEN, BUILDS_MAX, Build, is_empty
from ..domain.units import UnitPlan
from .inputs import Body, PlanIn, _text
from .runtime import BuildShelf, runtime_for

router = APIRouter(prefix="/api/builds")
BuildId = Annotated[str, Path(pattern=f"^{BUILD_ID}$")]


class BuildIn(Body):
    name: _text(BUILD_NAME_LEN, what="A build's name")  # type: ignore[valid-type]
    plan: PlanIn


class BuildsOut(BaseModel):
    builds: list[Build]


def _put(request: Request, body: BuildIn, build_id: str | None = None) -> Build:
    plan = UnitPlan.model_validate(body.plan.model_dump())
    if is_empty(plan):
        raise HTTPException(422, "There's nothing in this plan to save as a build.")
    build = runtime_for(request).builds.put(body.name, plan, build_id)
    if build is None:
        raise HTTPException(409, f"There's room for {BUILDS_MAX} builds. Delete one first.")
    return build


@router.get("")
def list_builds(request: Request) -> BuildsOut:
    return BuildsOut(builds=runtime_for(request).builds.list())


@router.post("")
def add_build(body: BuildIn, request: Request) -> Build:
    return _put(request, body)


@router.put("/{build_id}")
def set_build(build_id: BuildId, body: BuildIn, request: Request) -> Build:
    """Renames or replaces a build; one that was deleted comes back (Undo)."""
    return _put(request, body, build_id)


@router.delete("/{build_id}")
def delete_build(build_id: BuildId, request: Request) -> None:
    runtime_for(request).builds.delete(build_id)


def restore_builds(shelf: BuildShelf, items: Any) -> list[str]:
    """A backup's builds, each checked as a saved one is; damaged ones are left out. Returns the added ones' ids."""
    incoming: list[tuple[str, UnitPlan]] = []
    for item in items if isinstance(items, list) else []:
        try:
            body = BuildIn.model_validate({"name": item["name"], "plan": item["plan"]})
        except (ValidationError, KeyError, TypeError):
            continue
        plan = UnitPlan.model_validate(body.plan.model_dump())
        if not is_empty(plan):
            incoming.append((body.name, plan))
    return [build.id for build in shelf.restore(incoming)] if incoming else []
