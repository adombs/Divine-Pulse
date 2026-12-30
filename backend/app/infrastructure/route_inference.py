"""Load route-reference tables and adapt existing route queries."""

from __future__ import annotations

import json
from pathlib import Path

from ..domain.battle import Battle
from ..domain.routes import PART_TWO_CLASS_IDS, RouteReference, route_of as infer_route
from ..domain.runs import Run
from . import game_tables


def route_reference() -> RouteReference:
    data = Path(__file__).resolve().parents[1] / "data"
    scenarios = json.loads((data / "scenario_routes.json").read_text("utf-8"))
    classes = game_tables.memory()["classes"]
    return RouteReference(
        scenario_routes={int(key): value for key, value in scenarios["routes"].items()},
        part_two_classes=frozenset(
            classes[str(ident)]["name"].lower() for ident in PART_TWO_CLASS_IDS if str(ident) in classes
        ),
    )


def route_of(run: Run | None, battles: list[Battle]) -> str | None:
    return infer_route(run, battles, route_reference())
