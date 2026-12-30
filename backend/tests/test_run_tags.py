"""Run tags (#557): short labels a run carries, kept clean, listed with the run and kept on export and import."""

import pytest
from fastapi.testclient import TestClient

from app.domain.runs import MAX_TAGS, Run, clean_tags
from app.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        yield c


def make_run(client, name="Azure Moon"):
    return client.post("/api/runs", json={"name": name}).json()["id"]


def tags_of(client, run_id):
    return next(r for r in client.get("/api/runs").json()["runs"] if r["id"] == run_id)["tags"]


def test_clean_tags_trims_drops_blanks_and_repeats():
    assert clean_tags(["  Maddening ", "", "maddening", "Iron   man", "MADDENING"]) == ["Maddening", "Iron man"]
    assert len(clean_tags([f"t{i}" for i in range(10)])) == MAX_TAGS


def test_runs_saved_before_tags_have_none():
    assert Run.model_validate({"id": "old", "name": "Old run"}).tags == []


def test_set_tags_lists_them_with_the_run(client):
    run_id = make_run(client)
    assert tags_of(client, run_id) == []
    r = client.put(f"/api/runs/{run_id}/tags", json={"tags": ["Maddening", " maddening ", "Blind"]})
    assert r.status_code == 200 and r.json() == {"tags": ["Maddening", "Blind"]}
    assert tags_of(client, run_id) == ["Maddening", "Blind"]
    assert client.put(f"/api/runs/{run_id}/tags", json={"tags": []}).json() == {"tags": []}
    assert tags_of(client, run_id) == []


def test_tags_are_validated(client):
    run_id = make_run(client)
    assert client.put(f"/api/runs/{run_id}/tags", json={"tags": ["x" * 25]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/tags", json={"tags": [str(i) for i in range(MAX_TAGS + 1)]}).status_code == 422
    assert client.put(f"/api/runs/{run_id}/tags", json={"tags": ["ok"], "extra": 1}).status_code == 422
    assert client.put("/api/runs/missing/tags", json={"tags": ["ok"]}).status_code == 404


def test_tags_survive_export_and_import(client):
    run_id = make_run(client)
    client.put(f"/api/runs/{run_id}/tags", json={"tags": ["Ironman"]})
    exported = client.get(f"/api/runs/{run_id}/export").json()
    assert client.delete(f"/api/runs/{run_id}").status_code == 200  # the name is free again
    imported = client.post("/api/runs/import", json=exported)
    assert imported.status_code == 200, imported.text
    assert tags_of(client, imported.json()["id"]) == ["Ironman"]


def test_a_run_made_from_another_copies_its_tags(client):
    source = make_run(client)
    client.put(f"/api/runs/{source}/tags", json={"tags": ["Maddening", "Ironman"]})
    made = client.post("/api/runs", json={"name": "Silver Snow", "copy_from": source})
    assert made.status_code == 200 and made.json()["tags"] == ["Maddening", "Ironman"]
    assert tags_of(client, made.json()["id"]) == ["Maddening", "Ironman"]
    plain = client.post("/api/runs", json={"name": "Crimson Flower"}).json()
    assert plain["tags"] == [] and tags_of(client, plain["id"]) == []


def test_tagging_an_old_run_does_not_make_it_the_last_played(client):
    old, new = make_run(client, "Old"), make_run(client, "New")
    before = client.get("/api/runs").json()["runs"]
    assert [r["id"] for r in before] == [new, old]
    client.put(f"/api/runs/{old}/tags", json={"tags": ["Ironman"]})
    after = client.get("/api/runs").json()["runs"]
    assert [(r["id"], r["updated_at"]) for r in after] == [(r["id"], r["updated_at"]) for r in before]
    assert tags_of(client, old) == ["Ironman"]
