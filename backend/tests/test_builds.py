"""The Planner's shelf of builds (/api/builds), and its place in Back up everything."""
import json

import pytest
from fastapi.testclient import TestClient

from app.domain.builds import BUILD_NAME_LEN
from app.infrastructure import builds as store_module
from app.main import create_app

PLAN = {"classes": ["Brigand", "Wyvern Lord"], "skills": {"axe": "A"}, "abilities": ["Death Blow"],
        "supports": [{"partner": "petra", "rank": "A"}], "notes": "Mine"}
GONE = "0" * 32


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path, background=False)) as c:
        yield c


def add(client, name="Wyvern Lord", plan=PLAN):
    return client.post("/api/builds", json={"name": name, "plan": plan})


def names(client):
    return [b["name"] for b in client.get("/api/builds").json()["builds"]]


def test_a_build_keeps_the_plan_without_supports_and_notes_across_a_restart(client, tmp_path):
    assert names(client) == []
    build = add(client).json()
    assert build["plan"]["classes"] == PLAN["classes"] and build["plan"]["skills"] == PLAN["skills"]
    assert build["plan"]["supports"] == [] and build["plan"]["notes"] == ""
    add(client, "bow knight")
    with TestClient(create_app(tmp_path, background=False)) as again:
        assert names(again) == ["bow knight", "Wyvern Lord"]


def test_rename_delete_and_undo(client):
    build = add(client).json()
    url = f"/api/builds/{build['id']}"
    assert client.put(url, json={"name": "Flier", "plan": build["plan"]}).json()["id"] == build["id"]
    assert names(client) == ["Flier"]
    assert client.delete(url).status_code == 200 and names(client) == []
    assert client.delete(url).status_code == 200  # already gone
    client.put(url, json={"name": "Flier", "plan": build["plan"]})
    assert names(client) == ["Flier"]


def test_what_is_refused(client, monkeypatch):
    assert add(client, plan={"notes": "Only notes", "supports": PLAN["supports"]}).status_code == 422
    assert add(client, name="  ").status_code == 422
    assert client.put("/api/builds/..%5Cx", json={"name": "x", "plan": PLAN}).status_code == 422
    monkeypatch.setattr(store_module, "BUILDS_MAX", 1)
    build = add(client).json()
    assert add(client, "Another").status_code == 409
    assert client.put(f"/api/builds/{build['id']}", json={"name": "Renamed", "plan": PLAN}).status_code == 200


def test_a_damaged_file_is_kept_and_saving_works_again(client, tmp_path):
    (tmp_path / "builds.json").write_text("{}", encoding="utf-8")
    assert names(client) == []
    assert add(client).status_code == 200 and names(client) == ["Wyvern Lord"]
    assert [p.read_text("utf-8") for p in tmp_path.glob("*.broken.json")] == ["{}"]


def test_a_damaged_file_comes_back_from_its_backup(client, tmp_path):
    add(client)
    (tmp_path / "builds.json").write_text("not json", encoding="utf-8")
    assert names(client) == ["Wyvern Lord"]


def test_back_up_everything_has_the_builds_and_restores_only_what_is_missing(client):
    client.post("/api/runs", json={"name": "Azure Moon"})
    build = add(client).json()
    backup = client.get("/api/backup").json()
    assert [b["name"] for b in backup["builds"]] == ["Wyvern Lord"]
    assert client.post("/api/backup/restore", json=backup).json()["builds"] == []

    # Changed since: the backup's comes in beside it, and damaged ones are left out.
    client.put(f"/api/builds/{build['id']}", json={"name": "Wyvern Lord", "plan": {"classes": ["Fighter"]}})
    backup["builds"] += [None, {"name": "No plan"}, {"name": "x", "plan": {"classes": 3}}]
    result = client.post("/api/backup/restore", json=backup).json()
    assert len(result["builds"]) == 1 and names(client) == ["Wyvern Lord", "Wyvern Lord (restored)"]
    client.delete(f"/api/builds/{GONE}")

    # A backup from before builds still restores.
    del backup["builds"]
    assert client.post("/api/backup/restore", json=backup).json()["builds"] == []


def test_a_restored_name_stays_within_its_length(client):
    client.post("/api/runs", json={"name": "Azure Moon"})
    long = "x" * BUILD_NAME_LEN
    build = add(client, long).json()
    backup = json.loads(client.get("/api/backup").text)
    client.put(f"/api/builds/{build['id']}", json={"name": long, "plan": {"classes": ["Fighter"]}})
    client.post("/api/backup/restore", json=backup)
    assert sorted(len(n) for n in names(client)) == [BUILD_NAME_LEN, BUILD_NAME_LEN]
