"""GameMemory's battle reads (gamemem/fe3h.py) when the game hasn't written a field yet or part of memory isn't mapped:
the globals, the units around the army's copies, and the battle history's early returns. Made-up memory, no captures."""

from __future__ import annotations

import struct
import time

import pytest

from app.gamemem import battle, fe3h
from app.gamemem import history as h
from app.gamemem.fe3h import QUESTS, GameMemory

from test_gamemem import MAIN, FakeProcess

GLOBALS = MAIN + GameMemory.GLOBALS[0]
COPY = 0x7_0000_0000  # where the army's one battle copy is, in host memory


def reader(memory: dict[int, bytes], copies: dict[int, int] | None = None) -> GameMemory:
    m = GameMemory()
    m._process = FakeProcess(memory, [])
    m._main = MAIN
    m._copies = {1: COPY} if copies is None else copies
    return m


def globals_memory(**values: bytes) -> dict[int, bytes]:
    """Each named battle global at its offset (app/data/battle_fields.json)."""
    f = battle.fields()
    return {GLOBALS + getattr(f, name): data for name, data in values.items()}


# battle_globals


def test_outside_a_battle_every_global_is_unknown():
    m = reader(globals_memory(turn=b"\x03"), copies={})
    assert set(m.battle_globals().values()) == {None}


def test_globals_are_read_where_the_game_keeps_them():
    m = reader(globals_memory(
        turn=b"\x05", divine_pulse_charges=b"\x02", scenario=struct.pack("<H", 26), map=struct.pack("<H", 81),
        quest=bytes([40]), cursor_x=struct.pack("<i", 7), cursor_y=struct.pack("<i", -1),
    ))
    assert m.battle_globals() == {"turn": 5, "divine_pulse_charges": 2, "scenario": 26, "map": 81, "quest": 40,
                                  "cursor_x": 7, "cursor_y": -1}


@pytest.mark.parametrize("scenario", [fe3h.NO_SCENARIO, fe3h.NO_SCENARIO + 1, 0xFFFF])
def test_a_scenario_past_the_last_one_is_unknown(scenario):
    assert reader(globals_memory(scenario=struct.pack("<H", scenario))).battle_globals()["scenario"] is None


@pytest.mark.parametrize(("quest", "read"), [(0, 0), (QUESTS - 1, QUESTS - 1), (QUESTS, None), (255, None)])
def test_a_quest_past_the_quest_table_means_the_battle_is_not_for_a_quest(quest, read):
    assert reader(globals_memory(quest=bytes([quest]))).battle_globals()["quest"] == read


def test_a_field_that_cannot_be_read_stays_unknown_while_the_others_are_read():
    values = reader(globals_memory(turn=b"\x09", map=struct.pack("<H", 12))).battle_globals()
    assert values["turn"] == 9 and values["map"] == 12
    assert values["scenario"] is None and values["divine_pulse_charges"] is None and values["cursor_x"] is None


def test_globals_not_located_yet_are_not_read(monkeypatch):
    m = reader(globals_memory(turn=b"\x09", quest=b"\x01", map=struct.pack("<H", 12)))
    located = battle.fields()
    monkeypatch.setattr(battle, "fields", lambda: type(located)(**{**located.__dict__, "turn": None, "quest": None}))
    values = m.battle_globals()
    assert values["turn"] is None and values["quest"] is None and values["map"] == 12


# battle_units


def test_no_units_outside_a_battle_or_without_a_process():
    assert reader({}, copies={}).battle_units() == []
    m = reader({})
    m._process = None
    assert m.battle_units() == []


def test_units_are_read_from_the_first_copy_when_the_window_before_it_is_not_mapped(monkeypatch):
    low, high = battle.pool_window([COPY])
    decoded = []
    monkeypatch.setattr(battle, "decode_pool", lambda data, anchor, army, base: decoded.append((len(data), anchor, army, base)) or ["unit"])
    m = reader({COPY: bytes(high - COPY)})  # only from the copy onwards
    assert m.battle_units() == ["unit"]
    assert decoded == [(high - COPY, 0, {1}, COPY)]


def test_the_whole_window_is_read_when_it_is_mapped(monkeypatch):
    low, high = battle.pool_window([COPY])
    decoded = []
    monkeypatch.setattr(battle, "decode_pool", lambda data, anchor, army, base: decoded.append((len(data), anchor, base)) or [])
    reader({low: bytes(high - low)}).battle_units()
    assert decoded == [(high - low, COPY - low, low)]


def test_no_units_when_even_the_copy_cannot_be_read(monkeypatch):
    monkeypatch.setattr(battle, "decode_pool", lambda *args, **kwargs: pytest.fail("nothing to decode"))
    assert reader({}).battle_units() == []


# battle_history: when it gives up for this poll


def history_top(count: int, heads: list[int]) -> dict[int, bytes]:
    top = bytearray(h.TURNS_AT + 8 * h.MAX_TURNS - h.COUNT_AT)
    struct.pack_into("<I", top, 0, count)
    for n, head in enumerate(heads):
        struct.pack_into("<Q", top, h.TURNS_AT - h.COUNT_AT + 8 * n, head)
    return {GLOBALS + h.COUNT_AT: bytes(top)}


def test_no_history_outside_a_battle_or_when_its_list_cannot_be_read():
    assert reader(history_top(1, [0x100]), copies={}).battle_history([]) is None
    assert reader({}).battle_history([]) is None


def test_no_history_before_the_first_turn_starts():
    assert reader(history_top(0, [])).battle_history([]) is None


def test_the_arena_is_not_looked_for_again_until_its_retry_time(monkeypatch):
    m = reader(history_top(1, [0x100]))
    m._arena_retry = time.monotonic() + 60
    monkeypatch.setattr(m, "_find_arena", lambda *args: pytest.fail("looked again too soon"))
    assert m.battle_history([]) is None


def test_an_arena_not_found_sets_a_later_retry(monkeypatch):
    m = reader(history_top(1, [0x100]))
    looked = []
    monkeypatch.setattr(m, "_find_arena", lambda globals_at, first: looked.append((globals_at, first)))
    before = time.monotonic()
    assert m.battle_history([]) is None
    assert looked == [(GLOBALS, 0x100)]
    assert m._arena is None and m._arena_retry >= before + fe3h.BATTLE_RESCAN_S * 3


def test_turning_time_back_drops_the_decoded_entries():
    m = reader(history_top(2, [0x100]))
    m._arena = 0  # found; the entry at 0x100 isn't mapped, so the read stops there
    m._history = {(0x100, b"old"): ("entry", b"old")}
    m._history_count = 5
    assert m.battle_history([]) is None
    assert m._history == {} and m._history_count == 2


def test_more_entries_than_before_keep_the_decoded_ones():
    m = reader(history_top(7, [0x100]))
    m._arena = 0
    m._history = {(0x100, b"old"): ("entry", b"old")}
    m._history_count = 5
    m.battle_history([])
    assert m._history and m._history_count == 7
