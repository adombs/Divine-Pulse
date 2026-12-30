"""The game's list of marked enemies (gamemem/danger.py), as seen live on FE3H 1.2.0 (docs/game-memory.md)."""

import struct

from app.gamemem.danger import HEADER, NODE, WINDOW, marked_records

POOL = 0x81D9F528  # Switch address of the first node, as seen live
ROGUE, SOLDIER = 0x21BD0922DC, 0x21BD09260C  # two enemies' records


def window(first: int, last: int, count: int, nodes: dict[int, tuple[int, int, int]]) -> bytes:
    """A `danger_marks` read: the header, then the nodes (index -> record, next, previous)."""
    data = bytearray(WINDOW)
    struct.pack_into("<QQQII", data, 0, POOL, first, last, 100, count)
    for i, (record, nxt, prev) in nodes.items():
        struct.pack_into("<QQQ", data, HEADER + i * NODE, record, nxt, prev)
    return bytes(data)


def test_nothing_marked():
    assert marked_records(window(POOL, POOL, 0, {})) == []


def test_one_then_two_then_the_first_unmarked():
    # As read live: one Rogue marked; a second enemy marked after it; then the Rogue unmarked (its node's record
    # cleared, the list starting at the second node, which keeps its stale link back).
    assert marked_records(window(POOL, POOL, 1, {0: (ROGUE, 0, 0)})) == [ROGUE]
    two = window(POOL, POOL + NODE, 2, {0: (ROGUE, POOL + NODE, 0), 1: (SOLDIER, 0, POOL)})
    assert marked_records(two) == [ROGUE, SOLDIER]
    after = window(POOL + NODE, POOL + NODE, 1, {0: (0, POOL + NODE, 0), 1: (SOLDIER, 0, 0)})
    assert marked_records(after) == [SOLDIER]


def test_a_list_read_mid_change_gives_nothing_rather_than_garbage():
    loop = window(POOL, POOL, 2, {0: (ROGUE, POOL, 0)})  # points back at itself
    assert marked_records(loop) == [ROGUE]  # stops at the loop
    outside = window(POOL + 0x13, POOL, 1, {0: (ROGUE, 0, 0)})  # not on a node
    assert marked_records(outside) == []
    assert marked_records(window(POOL, POOL, 101, {0: (ROGUE, 0, 0)})) == []  # more than the pool holds
    assert marked_records(b"\0" * 8) == []


class Globals:
    """A game process holding only the global data, at `base`."""

    def __init__(self, base, data):
        self.base, self.data = base, data

    def read(self, address, size):
        at = address - self.base
        return self.data[at : at + size] if 0 <= at and at + size <= len(self.data) else None


def test_the_reader_gives_the_games_danger_area_and_the_marked_units_slots():
    from app.gamemem.battle import RECORD_SIZE, fields
    from app.gamemem.fe3h import GameMemory

    f = fields()
    data = bytearray(max(f.danger_area + 1, f.danger_marks + WINDOW))
    memory = GameMemory()
    memory._process, memory._main, memory._copies = Globals(0x1000 + memory.GLOBALS[0], data), 0x1000, {0: 0}
    memory._arena = 0x1FCF7A00000  # Switch memory's start in Eden's, as seen live
    assert memory.battle_danger() == (False, frozenset())  # nothing on
    data[f.danger_area] = 1
    assert memory.battle_danger() == (True, frozenset())  # the Danger Area (ZR)
    marks = window(POOL, POOL + NODE, 2, {0: (ROGUE, POOL + NODE, 0), 1: (SOLDIER, 0, POOL)})
    data[f.danger_marks : f.danger_marks + WINDOW] = marks
    slots = {(memory._arena + ROGUE) // RECORD_SIZE, (memory._arena + SOLDIER) // RECORD_SIZE}
    assert memory.battle_danger() == (True, frozenset(slots))  # numbered as decode_record numbers the units
    memory._arena = None  # the history not read yet: the marks can't be placed
    assert memory.battle_danger() == (True, frozenset())
    memory._copies = {}  # outside a battle
    assert memory.battle_danger() is None
