import asyncio
import json
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from starlette.requests import Request

from app.interface.api import events as events_endpoint
from app.domain.battle import Battle, BattleUnitStats
from app.domain.units import Unit
from app.gamemem.units import SCREEN_TITLE as MEMORY_TITLE
from app.infrastructure.events import EventBus
from app.main import create_app


def test_run_endpoints_keep_statuses_and_event_side_effects(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        assert client.get("/api/runs").json() == {"runs": [], "active_run_id": None}

        assert client.post("/api/runs", json={"name": "   "}).status_code == 422
        created = client.post("/api/runs", json={"name": "Azure Moon"})
        assert created.status_code == 200
        run_id = created.json()["id"]
        assert run_id == "azure-moon"
        assert client.post("/api/runs", json={"name": "azure moon"}).status_code == 409
        assert client.get("/api/runs").json()["runs"][0]["name"] == "Azure Moon"

        assert client.put("/api/runs/missing/ebst", json={"offense": "physical"}).status_code == 404
        assert client.delete(f"/api/runs/{run_id}/units/nobody").status_code in {404, 405}
        assert client.get("/api/settings").status_code == 200
        assert client.get("/api/battle").json() == {"battle": None}


def test_settings_validation_and_desktop_browser_response_contract(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        settings = client.get("/api/settings").json()
        body = {"max_recordings": settings["max_recordings"]}
        assert client.put("/api/settings", json={**body, "max_recordings": -1}).status_code == 422
        assert (
            client.put("/api/settings", json={**body, "window_mode": "fullscreen"}).json()["window_mode"]
            == "fullscreen"
        )
        assert client.post("/api/window/show").status_code == 404
        assert client.post("/api/window/mini").status_code == 404

        about = client.get("/api/about").json()
        assert about["desktop"] is False
        assert about["data_dir"] == str(tmp_path)
        assert client.get("/api/health").json()["app"] == "divine-pulse"


def test_run_response_schemas_and_per_request_window_view(tmp_path):
    app = create_app(tmp_path, background=False)
    schemas = app.openapi()["paths"]
    assert schemas["/api/runs"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "/RunSummary"
    )
    with TestClient(app) as client:
        original = app.state.runtime.operations.window
        modes = []
        app.state.set_window_mode = modes.append
        assert client.get("/api/about").json()["desktop"] is False
        client.put("/api/settings", json={"window_mode": "fullscreen"})
        assert modes == ["fullscreen"]
        assert client.post("/api/window/mini").status_code == 404  # no mini window without the desktop app
        minis = []
        app.state.open_mini_window = lambda: minis.append(True)
        assert client.post("/api/window/mini").status_code == 200
        assert minis == [True]
        assert app.state.runtime.operations.window is original


def test_run_response_values_match_the_wire_contract(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        created = client.post("/api/runs", json={"name": "Azure Moon"}).json()
        assert {"id", "name", "unit_count", "route", "created_at", "updated_at"} <= created.keys()
        assert created["route"] is None
        assert created["unit_count"] == 0
        fetched = client.get("/api/runs").json()["runs"][0]
        assert fetched["id"] == created["id"]
        assert fetched["name"] == created["name"]
        assert fetched["unit_count"] == created["unit_count"]
        assert fetched["route"] == created["route"]
        assert fetched["created_at"] == created["created_at"]
        assert fetched["updated_at"] >= created["updated_at"]


def test_unit_response_loads_legacy_saved_fields_and_emits_current_defaults(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as client:
        created = client.post("/api/runs", json={"name": "Azure Moon"}).json()
        run_id = created["id"]
        old_save = {
            "schema_version": 1,
            "id": run_id,
            "name": created["name"],
            "created_at": created["created_at"],
            "updated_at": created["updated_at"],
            "units": {"byleth": {"name": "Byleth"}},
        }

    (tmp_path / "runs" / f"{run_id}.json").write_text(json.dumps(old_save), encoding="utf-8")
    with TestClient(create_app(tmp_path, background=False)) as client:
        [unit] = client.get(f"/api/runs/{run_id}/units").json()
        assert unit["key"] == "byleth"
        assert unit["source"] == "manual"
        assert "portrait_gender" not in unit
        assert unit["ebst_effective"] == {"offense": "auto", "defense": "auto", "stats": ["hp", "spd"], "multipliers": {}}
        assert unit["combat_arts"] == []
        assert unit["skills"] == {}
        assert unit["base_values"] == {
            key: 0 for key in ("hp", "mv", "str", "mag", "dex", "spd", "lck", "def", "res", "cha")
        }


def test_settings_response_values_match_the_frontend_fields(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
        settings = client.get("/api/settings").json()
        assert {
            "max_recordings",
            "active_run_id",
            "port",
            "window_mode",
        } <= settings.keys()
        assert settings["window_mode"] in {"windowed", "fullscreen"}
        assert settings["active_run_id"] == run_id


def test_battle_response_values_include_derived_and_optional_legacy_fields(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
        old_battle = Battle(
            id="battle-1",
            run_id=run_id,
            started_at=datetime(2026, 10, 24, tzinfo=timezone.utc),
            ended_at=datetime(2026, 10, 24, tzinfo=timezone.utc),
            units=[
                BattleUnitStats(
                    key="byleth",
                    name="Byleth",
                    start_level=1,
                    level=2,
                    start={"hp": 20, "str": 5},
                    now={"hp": 22, "str": 6},
                )
            ],
        )
        app.state.battles.add(old_battle)
        current = client.get(f"/api/runs/{run_id}/battles").json()[0]
        assert current["active"] is False
        assert current["route"] is None
        assert current["seconds"] == 0
        assert current["level_ups"] == 1
        assert current["stat_points"] == 3
        assert current["units"][0]["level_ups"] == 1
        assert current["units"][0]["gains"] == {"hp": 2, "str": 1}
        assert current["units"][0]["female"] is False
        assert current["units"][0]["usage"] is None
        assert current["outlook"] is None


def test_event_publishers_and_sse_wire_message_keep_names_and_payloads(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        published = []
        app.state.events.add_listener(lambda name, data: published.append((name, data)))
        run_id = client.post("/api/runs", json={"name": "Golden Deer"}).json()["id"]
        assert published == [("runs_changed", None)]

        client.post(f"/api/runs/{run_id}/activate")
        assert published[-2:] == [
            ("runs_changed", None),
            ("battle", {"active": False}),
        ]

        app.state.store.put_unit(run_id, "byleth", Unit(name="Byleth"))
        client.put(f"/api/runs/{run_id}/units/byleth/ebst", json={"offense": "magical"})
        assert published[-1] == ("units_changed", {"run_id": run_id})

        app.state.battles.add(
            Battle(
                id="battle-1",
                run_id=run_id,
                started_at=datetime(2026, 10, 24, tzinfo=timezone.utc),
                ended_at=datetime(2026, 10, 24, tzinfo=timezone.utc),
            )
        )
        client.delete(f"/api/runs/{run_id}/battles/battle-1")
        assert published[-1] == ("battle", {"active": False, "history": True})

        scanner = app.state.scanner
        scanner._publish_status("watching", MEMORY_TITLE, "Byleth", force=True)
        assert published[-1] == (
            "auto",
            {
                "battle": [],
                "state": "watching",
                "screen": MEMORY_TITLE,
                "seeing": "Byleth",
                "message": "",
                "save_prompt": None,
            },
        )

        async def hello_event():
            request = Request({"type": "http", "app": app, "method": "GET", "path": "/api/events", "headers": []})
            response = await events_endpoint(request)
            first = await anext(response.body_iterator)
            await response.body_iterator.aclose()
            return response, first

        response, hello = asyncio.run(hello_event())
        assert response.media_type == "text/event-stream"
        assert response.headers["cache-control"] == "no-cache"
        assert hello == 'event: hello\ndata: {"notices": []}\n\n'

    async def sse_message():
        bus = EventBus()
        bus.bind(asyncio.get_running_loop())
        queue = bus.subscribe()
        bus.publish("units_changed", {"run_id": "golden-deer", "unit_key": None})
        message = await queue.get()
        bus.unsubscribe(queue)
        return message

    message = asyncio.run(sse_message())
    event, data = message.splitlines()[:2]
    assert event == "event: units_changed"
    assert json.loads(data.removeprefix("data: ")) == {"run_id": "golden-deer", "unit_key": None}


def test_marking_a_unit_dead_or_alive(tmp_path):
    from app.domain.battle import LogEntry

    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Classic"}).json()["id"]
        app.state.store.put_unit(run_id, "raphael", Unit(name="Raphael", game_id=20))
        app.state.battles.add(Battle(
            id="forest", run_id=run_id, map_name="Battle in the Forest",
            started_at=datetime(2026, 11, 6, tzinfo=timezone.utc), ended_at=datetime(2026, 11, 6, tzinfo=timezone.utc),
            units=[BattleUnitStats(key="raphael", name="Raphael", start_level=1, level=1, start={}, now={})],
            log=[LogEntry(t=12.5, turn=1, kind="fell", text="Raphael fell.", unit="raphael", actor_id="a:raphael", step=4)],
        ))
        [unit] = client.get(f"/api/runs/{run_id}/units").json()
        assert unit["death"] is None and unit["in_army"] is True and unit["on_roster"] is True



def test_roster_marks_are_set_and_cleared_in_one_call(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Marks"}).json()["id"]
        app.state.store.put_unit(run_id, "byleth", Unit(name="Byleth"))
        app.state.store.put_unit(run_id, "edelgard", Unit(name="Edelgard"))
        assert all(unit["marks"] == [] for unit in client.get(f"/api/runs/{run_id}/units").json())

        url = f"/api/runs/{run_id}/marks"
        five = ["star-gold", "circle-red", "square-blue", "triangle-green", "diamond-violet"]
        saved = client.put(url, json={"marks": {"byleth": five, "edelgard": ["circle-red"]}})
        assert saved.status_code == 200
        assert {unit["key"]: unit["marks"] for unit in saved.json()} == {"byleth": five, "edelgard": ["circle-red"]}

        client.put(url, json={"marks": {"edelgard": []}})
        marks = {unit["key"]: unit["marks"] for unit in client.get(f"/api/runs/{run_id}/units").json()}
        assert marks == {"byleth": five, "edelgard": []}

        assert client.put(url, json={"marks": {"byleth": [*five, "star-red"]}}).status_code == 422
        assert client.put(url, json={"marks": {"byleth": ["star-gold", "star-gold"]}}).status_code == 422
        assert client.put(url, json={"marks": {"nobody": ["star-gold"]}}).status_code == 404
        assert client.put(url, json={"marks": {"byleth": ["hexagon-gold"]}}).status_code == 422
        assert client.put(url, json={"marks": {"byleth": ["star-pink"]}}).status_code == 422
        assert client.put(url, json={"marks": {"byleth": "star-gold"}}).status_code == 422
        assert client.put(url, json={"marks": {}}).status_code == 422
        assert client.put("/api/runs/missing/marks", json={"marks": {"byleth": []}}).status_code == 404


def test_a_units_plan_is_saved_whole_and_kept(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Plans"}).json()["id"]
        app.state.store.put_unit(run_id, "felix", Unit(name="Felix", game_id=9))
        [unit] = client.get(f"/api/runs/{run_id}/units").json()
        assert unit["plan"] == {"classes": [], "skills": {}, "arts": [], "abilities": [], "equipment": [], "battalion": "", "supports": [], "notes": ""}

        plan = {
            "classes": ["Swordmaster", "Swordmaster", "Mortal Savant"],
            "skills": {"sword": "A", "reason": "C"},
            "arts": ["Wrath Strike"], "abilities": ["Sword Prowess Lv 3"], "equipment": ["Killing Edge"],
            "battalion": "Blue Lion Knights",
            "supports": [{"partner": "dimitri", "rank": "A"}, {"partner": "sylvain", "rank": "B"}, {"partner": "dimitri", "rank": "S"}],
            "notes": "Pair with @[Dimitri](unit:dimitri)\r\nfor the Lv 2 support.\x07",
        }
        saved = client.put(f"/api/runs/{run_id}/units/felix/plan", json=plan)
        assert saved.status_code == 200
        assert saved.json()["plan"]["classes"] == ["Swordmaster", "Mortal Savant"]
        assert saved.json()["plan"]["notes"] == "Pair with @[Dimitri](unit:dimitri)\nfor the Lv 2 support."
        # Stored on the unit itself.
        stored = app.state.store.get(run_id).units["felix"]
        assert stored.plan.skills == {"sword": "A", "reason": "C"}

        assert client.put(f"/api/runs/{run_id}/units/nobody/plan", json=plan).status_code == 404
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"skills": {"sword": "Z"}}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"notes": "x" * 20001}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"classes": ["x"] * 31}).status_code == 422
        # No more than a unit can equip.
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"arts": ["a", "b", "c", "d"]}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"abilities": list("abcdef")}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"equipment": list("abcdefg")}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"supports": [{"partner": "x", "rank": "Z"}]}).status_code == 422
        assert client.put(f"/api/runs/{run_id}/units/felix/plan", json={"extra": 1}).status_code == 422

        # Deleting a plan saves an empty one.
        deleted = client.put(f"/api/runs/{run_id}/units/felix/plan", json=unit["plan"])
        assert deleted.status_code == 200 and deleted.json()["plan"] == unit["plan"]
        assert app.state.store.get(run_id).units["felix"].plan == type(stored.plan)()


def test_a_plan_for_a_character_off_the_roster_is_kept_until_they_join(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Recruits"}).json()["id"]
        assert client.get(f"/api/runs/{run_id}/plans").json() == {"plans": {}}

        plan = {"classes": ["Bow Knight"], "supports": [{"partner": "raphael", "rank": "B"}], "notes": "Recruit in Part I"}
        saved = client.put(f"/api/runs/{run_id}/plans/leonie", json=plan)
        assert saved.status_code == 200 and saved.json()["classes"] == ["Bow Knight"]
        assert client.get(f"/api/runs/{run_id}/plans").json()["plans"]["leonie"]["notes"] == "Recruit in Part I"

        assert client.put(f"/api/runs/{run_id}/plans/Not A Key", json=plan).status_code == 422
        assert client.put(f"/api/runs/{run_id}/plans/leonie", json={"extra": 1}).status_code == 422
        assert client.put("/api/runs/missing/plans/leonie", json=plan).status_code == 404

        # Joining the roster brings the plan along, and it leaves the off-roster plans.
        app.state.store.put_unit(run_id, "leonie", Unit(name="Leonie", game_id=30))
        [unit] = client.get(f"/api/runs/{run_id}/units").json()
        assert unit["plan"]["classes"] == ["Bow Knight"] and unit["plan"]["supports"] == [{"partner": "raphael", "rank": "B"}]
        assert client.get(f"/api/runs/{run_id}/plans").json() == {"plans": {}}

        # An empty plan forgets it.
        client.put(f"/api/runs/{run_id}/plans/lorenz", json={"notes": "maybe"})
        client.put(f"/api/runs/{run_id}/plans/lorenz", json={})
        assert client.get(f"/api/runs/{run_id}/plans").json() == {"plans": {}}


def test_new_run_copies_another_runs_rules_and_plans(tmp_path):
    from app.domain.runs import Rule
    from app.domain.units import Unit, UnitPlan

    app = create_app(tmp_path, background=False)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        source = client.post("/api/runs", json={"name": "First Try"}).json()["id"]
        app.state.store.set_ruleset(source, [Rule(name="No resets", description="")])
        app.state.store.set_plan(source, "waiting", UnitPlan(notes="later"))
        app.state.store.put_unit(source, "joined", Unit(name="Made Up", plan=UnitPlan(notes="now")))

        copy = client.post("/api/runs", json={"name": "Retry", "copy_from": source}).json()["id"]
        new = app.state.store.get(copy)
        assert [r.name for r in new.ruleset] == ["No resets"]
        assert {k: p.notes for k, p in new.plans.items()} == {"waiting": "later", "joined": "now"}
        assert new.units == {}

        assert client.post("/api/runs", json={"name": "Other", "copy_from": "missing"}).status_code == 404
        assert len(client.get("/api/runs").json()["runs"]) == 2
