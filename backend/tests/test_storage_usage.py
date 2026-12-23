"""Settings → Storage: sizes of the data folder's parts and of each run's files (GET /api/storage). Read only."""

import pytest
from fastapi.testclient import TestClient

from app.infrastructure.storage_usage import DataFolderMeter
from app.main import create_app


def write(path, size):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * size)


def test_parts_and_runs_are_measured_without_mixing_runs(tmp_path):
    write(tmp_path / "runs" / "vw.json", 100)
    write(tmp_path / "runs" / "vw.json.bak", 90)
    write(tmp_path / "runs" / "vw-2.json", 50)
    write(tmp_path / "battles" / "vw.json", 1000)
    write(tmp_path / "battles" / "vw.before-map-repair-1.json", 300)
    write(tmp_path / "battles" / "vw.discarded.json", 400)
    write(tmp_path / "battles" / "vw-2.json", 700)
    write(tmp_path / "runs" / "deleted" / "old-20260101-000000.json", 60)
    write(tmp_path / "save-backups" / "slot" / "a" / "data", 5000)
    write(tmp_path / "tracker.log", 20)
    write(tmp_path / "settings.json", 10)
    assets = tmp_path / "elsewhere" / "game-assets"
    write(assets / "images" / "a.png", 3000)
    before = sorted(p.relative_to(tmp_path) for p in tmp_path.rglob("*"))

    report = DataFolderMeter(tmp_path, game_assets=lambda: assets).measure([("vw", "Verdant Wind"), ("vw-2", "VW 2")])

    parts = {p.id: p for p in report.parts}
    assert parts["runs"].bytes == 240 and parts["runs"].files == 3
    assert parts["battles"].bytes == 2000
    assert parts["set-aside"].bytes == 400
    assert parts["deleted-runs"].bytes == 60
    assert parts["save-backups"].bytes == 5000
    assert parts["game-files"].bytes == 3000
    assert parts["logs"].bytes == 20
    assert parts["other"].bytes == 10 + 3000  # settings, and the folder the assets were put in here
    assert "recordings" not in parts and "window" not in parts  # empty parts aren't listed
    vw, vw2 = report.runs
    assert (vw.run_bytes, vw.battles_bytes, vw.set_aside_bytes) == (190, 1300, 400)
    assert (vw2.run_bytes, vw2.battles_bytes, vw2.set_aside_bytes) == (50, 700, 0)
    assert report.total == sum(p.bytes for p in report.parts)
    # Nothing was written or removed.
    assert sorted(p.relative_to(tmp_path) for p in tmp_path.rglob("*")) == before


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as c:
        yield c


def test_storage_endpoint_lists_the_runs(client, tmp_path):
    run_id = client.post("/api/runs", json={"name": "Golden Wildfire"}).json()["id"]
    report = client.get("/api/storage").json()
    assert report["folder"] == str(tmp_path)
    assert [r["run_id"] for r in report["runs"]] == [run_id]
    assert report["runs"][0]["name"] == "Golden Wildfire"
    assert report["runs"][0]["run_bytes"] > 0
    assert {"runs", "battles"} <= {p["id"] for p in report["parts"]}


def test_a_file_that_goes_away_while_measuring_doesnt_hide_the_rest(tmp_path, monkeypatch):
    for name, size in (("a", 10), ("gone", 500), ("z", 30)):
        write(tmp_path / "webview" / name, size)
    stat = type(tmp_path).stat

    def vanishing(self, **kwargs):
        if self.name == "gone":
            raise FileNotFoundError(self)
        return stat(self, **kwargs)

    monkeypatch.setattr(type(tmp_path), "stat", vanishing)
    window = next(p for p in DataFolderMeter(tmp_path, game_assets=lambda: tmp_path / "none").measure([]).parts if p.id == "window")
    assert (window.bytes, window.files) == (40, 2)
