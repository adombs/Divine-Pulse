"""docs/api-contracts.md's route index names every route the app answers, and nothing else."""

import re
from pathlib import Path

from fastapi.routing import APIRoute

from app.main import create_app

GUIDE = Path(__file__).resolve().parents[2] / "docs" / "api-contracts.md"
ROW = re.compile(r"^\| `(GET|POST|PUT|PATCH|DELETE) (/[^`]*)` \|", re.MULTILINE)


def indexed_routes() -> list[str]:
    text = GUIDE.read_text(encoding="utf-8")
    section = text.split("## Route index", 1)[1].split("\n## ", 1)[0]
    return [f"{method} {path}" for method, path in ROW.findall(section)]


def app_routes(tmp_path) -> set[str]:
    """Every method and path the app serves: the API from its OpenAPI schema, and the routes kept out of the schema
    (`/game-assets/{path}`), leaving out the frontend's page routes and FastAPI's own /docs, /redoc and /openapi.json."""
    app = create_app(tmp_path, background=False)
    routes = {
        f"{method.upper()} {path}" for path, operations in app.openapi()["paths"].items() for method in operations
    }
    for route in app.routes:
        if isinstance(route, APIRoute) and not route.include_in_schema and route.path != "/{path:path}":
            path = re.sub(r"\{(\w+):\w+\}", r"{\1}", route.path)
            routes |= {f"{method} {path}" for method in route.methods if method not in {"HEAD", "OPTIONS"}}
    return routes


def test_the_index_lists_every_route_once(tmp_path):
    indexed = indexed_routes()
    served = app_routes(tmp_path)
    assert len(served) > 50  # the routes were found at all
    assert sorted(r for r in set(indexed) if indexed.count(r) > 1) == [], "listed twice"
    assert sorted(served - set(indexed)) == [], "served but missing from the route index in docs/api-contracts.md"
    assert sorted(set(indexed) - served) == [], "in the route index but no longer served"


def test_the_index_is_read_from_its_own_section():
    """The Duplicate battles and Game assets tables below the index have rows in the same form; they don't count."""
    indexed = indexed_routes()
    assert "GET /api/health" in indexed
    assert indexed.count("GET /api/runs/{run_id}/battles/duplicates") == 1
    assert indexed.count("GET /api/game-assets/status") == 1
