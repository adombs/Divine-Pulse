"""The date and Byleth's professor level (#422): read with the roster, checked against themselves, kept with the run."""

import struct

import pytest
from fastapi.testclient import TestClient

from app.bonuses import BonusTable
from app.config import BONUSES_FILE, SettingsStore
from app.domain.calendar import CalendarState, ProfessorLevel
from app.domain.runs import Run
from app.events import EventBus
from app.gamefiles.extract import data as extract
from app.gamemem import calendar
from app.gamemem.fe3h import ROSTER_SIZE, VERSIONS, GameMemory, Snapshot
from app.infrastructure import polling
from app.infrastructure.game_assets import GameAssetError
from app.infrastructure.polling import Scanner
from app.main import create_app
from app.storage import RunStore
from helpers.synthetic_roster import DATA

LEVELS = [{"level": "E", "exp": 0, "points": 2}, {"level": "E+", "exp": 50, "points": 2}, {"level": "D", "exp": 200, "points": 5}]


def block(exp=60, day=26, month=4, points=2):
    raw = bytearray(calendar.CALENDAR_SIZE)
    struct.pack_into("<H", raw, 0x00, exp)
    raw[0x14], raw[0x15], raw[0x16] = day, month, points
    return bytes(raw)


def test_the_importer_names_the_levels_in_order():
    def row(exp, points):
        raw = bytearray(20)
        struct.pack_into("<H", raw, 2, exp)
        raw[6] = points
        return bytes(raw)

    assert extract.professor_levels([row(0, 2), row(50, 5)]) == {
        "levels": [{"level": "E", "exp": 0, "points": 2}, {"level": "E+", "exp": 50, "points": 5}],
    }


def test_the_level_follows_from_the_experience():
    assert calendar.decode_calendar(block(), LEVELS) == CalendarState(
        month=7, day=26, professor=ProfessorLevel(level="E+", exp=60, next_at=200))
    assert calendar.decode_calendar(block(exp=50), LEVELS).professor.level == "E+"  # exactly where it starts
    assert calendar.decode_calendar(block(exp=900, points=5), LEVELS).professor == ProfessorLevel(level="D", exp=900)


@pytest.mark.parametrize("held, shown", [(1, 4), (9, 12), (10, 1), (12, 3)])
def test_the_school_year_starts_in_april(held, shown):
    assert calendar.decode_calendar(block(month=held), LEVELS).month == shown


def test_before_the_first_free_day_there_are_no_activity_points():
    assert calendar.decode_calendar(block(points=0), LEVELS) is not None


def test_a_level_just_gained_may_still_have_the_last_ones_points():
    assert calendar.decode_calendar(block(exp=200, points=2), LEVELS).professor.level == "D"
    assert calendar.decode_calendar(block(exp=60, points=5), LEVELS) is None  # never the next one's


@pytest.mark.parametrize("raw, levels", [
    (b"", LEVELS),  # not read
    (block()[:-1], LEVELS),  # cut short
    (block(), []),  # an import from before the levels were extracted
    (block(month=0), LEVELS), (block(month=13), LEVELS), (block(day=0), LEVELS), (block(day=32), LEVELS),
    (block(points=5), LEVELS),  # not the points of its own level: this isn't the calendar
])
def test_a_block_that_does_not_add_up_is_not_used(raw, levels):
    assert calendar.decode_calendar(raw, levels) is None


def test_the_levels_come_from_the_import(monkeypatch):
    class Assets:
        found = {"levels": LEVELS}

        def json(self, rel):
            assert rel == "data/professor-levels.json"
            return self.found

    monkeypatch.setattr(calendar.game_tables, "game_assets", Assets)
    assert calendar.professor_levels() == LEVELS
    monkeypatch.setattr(Assets, "found", None)
    assert calendar.professor_levels() == []

    def missing(self, rel):
        raise GameAssetError(rel, "not listed in the import manifest")

    monkeypatch.setattr(Assets, "json", missing)
    assert calendar.professor_levels() == []


def test_an_import_without_the_levels_still_tracks_the_roster(scanner, monkeypatch):
    monkeypatch.setattr(polling, "professor_levels", calendar.professor_levels)  # the test import has none
    scanner._tick(), scanner._tick()
    run = scanner.store.get(scanner.run_id)
    assert run.units and run.calendar is None


@pytest.mark.parametrize("readable", [True, False])
def test_the_reader_takes_the_block_with_the_roster(readable):
    version, main = VERSIONS[0], 0x1000

    class Process:
        def read(self, address, size):
            if address == main + version.build_id_offset:
                return version.build_id
            if address == main + version.roster_offset:
                return DATA[:size]
            if address == main + version.calendar_offset:
                return block()[:size] if readable else None
            return None

    memory = GameMemory()
    memory._process, memory._main, memory.version = Process(), main, version
    snapshot = memory._read_once()
    # A block that can't be read never costs the roster.
    assert snapshot.roster == DATA[:ROSTER_SIZE] and snapshot.calendar == (block() if readable else b"")


class Memory:
    calendar = block()

    def read(self):
        return Snapshot(DATA[:ROSTER_SIZE], DATA[ROSTER_SIZE:], calendar=self.calendar)


@pytest.fixture
def scanner(tmp_path, roster_import, monkeypatch):
    monkeypatch.setattr(polling, "professor_levels", lambda: LEVELS)
    settings = SettingsStore(tmp_path / "settings.json")
    store = RunStore(tmp_path / "runs")
    run = store.create("Test run")
    settings.update(active_run_id=run.id)
    sc = Scanner(store, settings, EventBus(), BonusTable.load(BONUSES_FILE), memory=Memory())
    sc.run_id = run.id
    return sc


def test_the_run_follows_the_calendar(scanner, monkeypatch):
    scanner._tick()
    assert scanner.store.get(scanner.run_id).calendar is None  # one read: not yet agreed
    scanner._tick()
    assert scanner.store.get(scanner.run_id).calendar.day == 26
    told = []
    monkeypatch.setattr(scanner.events, "publish", lambda event, data=None: told.append(event))
    scanner.memory.calendar = block(day=27)
    scanner._tick(), scanner._tick()
    # A day passed and nothing else: the runs are read again, the units aren't.
    assert scanner.store.list()[0].calendar.day == 27 and told.count("runs_changed") == 1 and "units_changed" not in told
    scanner.memory.calendar = b""
    scanner._tick(), scanner._tick()
    assert scanner.store.get(scanner.run_id).calendar.day == 27  # unreadable: the last one stays


def test_runs_saved_before_the_calendar_have_none():
    assert Run.model_validate({"id": "old", "name": "Old run"}).calendar is None


def test_the_api_lists_it_with_the_run_and_an_export_carries_it(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
        assert client.get("/api/runs").json()["runs"][0]["calendar"] is None
        exported = client.get(f"/api/runs/{run_id}/export").json()
        exported["run"]["calendar"] = {"month": 7, "day": 26, "professor": {"level": "D", "exp": 210, "next_at": None}}
        imported = client.post("/api/runs/import", params={"name": "Copy"}, json=exported)
        assert imported.status_code == 200 and imported.json()["calendar"]["day"] == 26
