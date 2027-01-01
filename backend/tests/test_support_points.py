"""Support points (#295): read from the game's counters by the imported pairs' rows, kept with the run and served."""

import struct

import pytest
from fastapi.testclient import TestClient

from app.bonuses import BonusTable
from app.config import BONUSES_FILE, SettingsStore
from app.domain.runs import Run
from app.domain.supports import SupportPoints
from app.events import EventBus
from app.gamefiles.extract import data
from app.gamemem import supports
from app.gamemem.fe3h import ROSTER_SIZE, VERSIONS, GameMemory, Snapshot
from app.infrastructure import polling
from app.infrastructure.game_assets import GameAssetError
from app.infrastructure.polling import Scanner
from app.main import create_app
from app.storage import RunStore
from helpers.synthetic_roster import DATA

PAIRS = {0: (0, 2), 3: (2, 4), 5: (4, 9)}  # rows 1, 2 and 4 are unused


def counters(**rows):
    points = [0] * supports.SUPPORT_ROWS
    for row, value in rows.items():
        points[int(row[1:])] = value
    return struct.pack(f"<{supports.SUPPORT_ROWS}H", *points)


def test_the_importer_keeps_each_pair_s_row():
    def pair(a, b):
        row = bytearray(12)
        struct.pack_into("<HH", row, 2, a, b)
        row[9] = 0x01
        return bytes(row)

    # The list is sorted by character, so the row is the only way back to the table's order.
    found = data.supports([pair(5, 6), b"\xff" * 12, pair(2, 3)], {})
    assert [(p["row"], p["a"], p["b"]) for p in found] == [(2, 2, 3), (0, 5, 6)]


def test_points_are_matched_to_pairs_by_row():
    assert supports.decode_support_points(counters(r0=100, r5=42), PAIRS) == [
        SupportPoints(a=0, b=2, points=100), SupportPoints(a=4, b=9, points=42),
    ]


def test_a_new_game_has_no_points_which_is_not_unknown():
    assert supports.decode_support_points(counters(), PAIRS) == []


@pytest.mark.parametrize("raw, pairs", [
    (b"", PAIRS),  # not read
    (counters(r0=1)[:-2], PAIRS),  # cut short
    (counters(r0=1), {}),  # an import from before the rows were kept
    (counters(r3=0xFFFF), PAIRS),  # not support points at all
])
def test_what_can_t_be_told_is_unknown(raw, pairs):
    assert supports.decode_support_points(raw, pairs) is None


def test_a_row_no_pair_uses_is_not_judged():
    assert supports.decode_support_points(counters(r1=0xFFFF, r3=7), PAIRS) == [SupportPoints(a=2, b=4, points=7)]


def test_rows_come_from_the_import(monkeypatch):
    class Assets:
        def json(self, rel):
            assert rel == "data/supports.json"
            return {"pairs": [{"a": 1, "b": 2, "row": 7}, {"a": 3, "b": 4}, {"a": 5, "b": 6, "row": 999}]}

    monkeypatch.setattr(supports.game_tables, "generation", lambda: ("rows from the import",))
    monkeypatch.setattr(supports.game_tables, "game_assets", Assets)
    assert supports.pairs_by_row() == {7: (1, 2)}


def test_a_damaged_support_table_gives_no_rows(monkeypatch):
    class Assets:
        def json(self, rel):
            raise GameAssetError(rel, "cannot decode JSON")

    monkeypatch.setattr(supports.game_tables, "generation", lambda: ("a damaged table",))
    monkeypatch.setattr(supports.game_tables, "game_assets", Assets)
    assert supports.pairs_by_row() == {}


@pytest.mark.parametrize("readable", [True, False])
def test_the_reader_takes_the_counters_with_the_roster(readable):
    version, main, raw = VERSIONS[0], 0x1000, counters(r0=5)

    class Process:
        def read(self, address, size):
            if address == main + version.build_id_offset:
                return version.build_id
            if address == main + version.roster_offset:
                return DATA[:size]
            if address == main + version.supports_offset:
                return raw[:size] if readable else None
            return None

    memory = GameMemory()
    memory._process, memory._main, memory.version = Process(), main, version
    snapshot = memory._read_once()
    # Unreadable counters never cost the roster.
    assert snapshot.roster == DATA[:ROSTER_SIZE] and snapshot.support_points == (raw if readable else b"")


class Memory:
    def __init__(self):
        self.points = counters()

    def read(self):
        return Snapshot(DATA[:ROSTER_SIZE], DATA[ROSTER_SIZE:], support_points=self.points)


@pytest.fixture
def scanner(tmp_path, roster_import, monkeypatch):
    monkeypatch.setattr(polling, "pairs_by_row", lambda: PAIRS)
    settings = SettingsStore(tmp_path / "settings.json")
    store = RunStore(tmp_path / "runs")
    run = store.create("Test run")
    settings.update(active_run_id=run.id)
    sc = Scanner(store, settings, EventBus(), BonusTable.load(BONUSES_FILE), memory=Memory())
    sc.run_id = run.id
    return sc


def kept(sc):
    return sc.store.get(sc.run_id).supports


def test_the_run_follows_the_game_s_points(scanner, monkeypatch):
    scanner._tick()
    assert kept(scanner) is None  # one read: not yet agreed
    scanner._tick()
    assert kept(scanner) == []
    told = []
    monkeypatch.setattr(scanner.events, "publish", lambda event, data=None: told.append((event, data)))
    scanner.memory.points = counters(r3=100)
    scanner._tick(), scanner._tick()
    assert kept(scanner) == [SupportPoints(a=2, b=4, points=100)]
    # Only the points changed: the pages are still told once.
    assert [d for e, d in told if e == "units_changed"] == [{"run_id": scanner.run_id, "unit_key": None}]


def test_points_that_can_t_be_read_leave_the_last_ones(scanner):
    scanner.memory.points = counters(r3=100)
    scanner._tick(), scanner._tick()
    scanner.memory.points = b""
    scanner._tick(), scanner._tick()
    assert kept(scanner) == [SupportPoints(a=2, b=4, points=100)]


def test_runs_saved_before_support_points_have_none():
    assert Run.model_validate({"id": "old", "name": "Old run"}).supports is None


def test_the_api_serves_them_and_an_export_carries_them(tmp_path):
    app = create_app(tmp_path, background=False)
    with TestClient(app) as client:
        run_id = client.post("/api/runs", json={"name": "Azure Moon"}).json()["id"]
        assert client.get(f"/api/runs/{run_id}/supports").json() == {"supports": None}
        assert client.get("/api/runs/missing/supports").status_code == 404
        exported = client.get(f"/api/runs/{run_id}/export").json()
        exported["run"]["supports"] = [{"a": 2, "b": 4, "points": 101}]
        imported = client.post("/api/runs/import", params={"name": "Copy"}, json=exported)
        assert imported.status_code == 200, imported.text
        served = client.get(f"/api/runs/{imported.json()['id']}/supports").json()
        assert served == {"supports": [{"a": 2, "b": 4, "points": 101}]}
