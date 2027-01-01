"""The Awakening reader against a made-up 3DS memory: invented units, names and values."""

import struct
import zlib

import pytest

from app.gamemem import awakening, citra, emulators
from app.gamemem.awakening import AwakeningMemory, weapon_rank
from app.gamemem.fe3h import GameMemoryError
from app.system import MEMORY_ACCESS_HELP
from app.system import memory as system_memory
from app.system.memory import AccessDenied, Region

SIZE = 0x40000
CHUNK = 0x8000
LINEAR = citra.OLD_LINEAR
HOST = 0x7000000

TABLE = 0x20000
ITEMS = 0x3000
SKILLS = 0x5000
ARCHIVE = 0x6000
UNITS = 0x10000
HEAP = 0x30000


class Image:
    """The 3DS's memory, laid out as the reader expects it."""

    def __init__(self):
        self.data = bytearray(SIZE)
        self.heap = HEAP
        self.units = 0
        self.characters = {}
        self.table = TABLE
        self._items()
        self._skills()

    def put(self, at, fmt, *values):
        struct.pack_into("<" + fmt, self.data, at, *values)

    def alloc(self, payload):
        at = self.heap
        self.data[at : at + len(payload)] = payload
        self.heap += len(payload) + 1
        self.heap += -self.heap % 4
        return LINEAR + at

    def string(self, text):
        # Not aligned, like the game's: a byte of its own before it, so a NUL precedes it.
        return self.alloc(b"\0" + text.encode("shift-jis") + b"\0") + 1

    def _items(self):
        for number, iid, key, full in ((1, "IID_a", "MIID_a", 40), (2, "IID_b", "MIID_b", 0),
                                       (3, "IID_鋼の剣", "MIID_c", 35), (4, "IID_銀の剣", "MIID_d", 30)):
            at = ITEMS + number * awakening.ITEM_STRIDE
            self.put(at, "II", self.string(iid), self.string(key))
            self.put(at + 0x0C, "H", number)
            self.put(at + 0x17, "B", full)

    def _skills(self):
        for number, key in enumerate(("MRSID_none", "MRSID_x", "MRSID_力＋２", "MRSID_y")):
            self.put(SKILLS + number * awakening.SKILL_STRIDE, "III", 0, number, self.string(key))

    def archive(self, texts):
        # The archive's name is the first thing in its data; the texts follow, then the labels and keys.
        name = awakening.ARCHIVE_NAME
        strings = name.ljust(len(name) + len(name) % 2, b"\0")
        keys, entries = b"", b""
        for key, text in texts.items():
            entries += struct.pack("<II", len(strings), len(keys))
            strings += text.encode("utf-16-le") + b"\0\0"
            keys += key.encode("shift-jis") + b"\0"
        body = strings + entries + keys
        header = struct.pack("<4I", 0x20 + len(body), len(strings), 0, len(texts)).ljust(0x20, b"\0")
        self.data[ARCHIVE : ARCHIVE + 0x20 + len(body)] = header + body

    def character(self, pid, mpid=None, base=(0,) * 8):
        record = bytearray(0x24)
        struct.pack_into("<I", record, 0x08, self.string(pid))
        struct.pack_into("<I", record, 0x14, self.string(mpid) if mpid else 0)
        struct.pack_into("<8b", record, 0x1C, *base)
        return self.alloc(record)

    def job(self, jid="JID_t", mjid="MJID_t", base=(0,) * 8, move=5, uses=(1, 0, 0, 0, 0, 0)):
        record = bytearray(0x5A)
        struct.pack_into("<I", record, 0x08, self.string(jid))
        struct.pack_into("<I", record, 0x10, self.string(mjid))
        struct.pack_into("<8b", record, 0x18, *base)
        record[0x51] = move
        record[0x54:0x5A] = bytes(uses)
        return self.alloc(record)

    def avatar(self, name, asset, flaw):
        return self.alloc(name.encode("utf-16-le").ljust(0x1A, b"\0") + bytes((asset, flaw)))

    def unit(self, pid="PID_t", *, mpid="MPID_t", base=(0,) * 8, job=None, gains=(0,) * 8, level=1, exp=0, hp=10,
             at=(0, 0), items=(), skills=(), weapons=(0,) * 6, avatar=0):
        address = UNITS + self.units * 0x120
        self.units += 1
        self.put(address + 0x64, "I", self.character(pid, None if avatar else mpid, base))
        self.put(address + 0x68, "I", job or self.job())
        self.put(address + 0x74, "I", avatar)
        self.put(address + 0x84, "8b", *gains)
        self.put(address + 0x8D, "5B", level, exp, hp, *at)
        for n, item in enumerate(items):
            self.put(address + 0xA0 + 4 * n, "HBB", *item)
        self.put(address + 0xB4, f"{len(skills)}H", *skills)
        self.put(address + 0xBE, "6B", *weapons)
        return LINEAR + address

    def armies(self, player=(), enemy=(), table=None):
        table = self.table if table is None else table
        self.table = table
        for index in range(8):
            units = {0: player, 1: enemy}.get(index, ())
            entry = table + 12 * index
            self.put(entry, "IIH", units[0] if units else 0, units[-1] if units else 0, index)
            for n, unit in enumerate(units):
                at = unit - LINEAR
                self.put(at + 0x08, "II", units[n - 1] if n else 0, units[n + 1] if n + 1 < len(units) else 0)
                self.put(at + 0x6C, "I", LINEAR + entry)


class Process:
    pid = 1

    def __init__(self, image, skip=0x40, others=()):
        self.image, self.skip = image, skip
        self.others, self.unreadable = others, []
        self.closed = False
        self.searches = self.reads = 0

    def regions(self):
        self.searches += 1
        yield from self.others
        yield Region(HOST, SIZE + 0x1000, False, True)

    def read(self, address, size):
        self.reads += 1
        if not (HOST <= address and address + size <= HOST + SIZE + 0x1000):
            return bytes(size)
        at = address - HOST
        if any(at < end and at + size > start for start, end in self.unreadable):
            return None
        whole = bytes(self.skip) + bytes(self.image.data) + bytes(0x1000 - self.skip)
        return whole[at : at + size]

    def alive(self):
        return True

    def close(self):
        self.closed = True


class Clock:
    now = 100.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def small_memory(monkeypatch):
    monkeypatch.setattr(citra, "FCRAM_SIZE", SIZE)
    monkeypatch.setattr(citra, "SLACK", 0x2000)
    monkeypatch.setattr(awakening, "SCAN_CHUNK", CHUNK)
    monkeypatch.setattr(awakening, "NEAR", 0x20000)


@pytest.fixture
def emulator(monkeypatch):
    """emulator(process) makes a Lime3DS with that memory the only running program."""

    def use(process):
        monkeypatch.setattr(emulators, "find_processes",
                            lambda names: [(1, sorted(n for n in names if n.startswith("lime3ds"))[0])])

        def open_it(pid):
            if isinstance(process, Exception):
                raise process
            process.closed = False
            return process

        monkeypatch.setattr(awakening, "open_process", open_it)

    return use


def world():
    image = Image()
    image.archive({"MPID_t": "Testa", "MPID_u": "Umber", "MJID_t": "Tester", "MJID_f": "Fighterish",
                   "MIID_a": "Stick", "MIID_b": "Relic", "MIID_c": "Blade", "MIID_d": "Shiny",
                   "MRSID_x": "Hop", "MRSID_力＋２": "Heft"})
    return image


def simple(image=None):
    image = image or world()
    image.armies([image.unit()])
    return image


def open_reader(emulator, image, **kwargs):
    process = Process(image, **kwargs)
    emulator(process)
    clock = Clock()
    return AwakeningMemory(clock=clock), process, clock


def test_a_unit_is_decoded(emulator):
    image = world()
    job = image.job("JID_t女", "MJID_f", base=(16, 4, 3, 5, 5, 0, 5, 3), move=6, uses=(1, 0, 1, 0, 0, 1))
    unit = image.unit("PID_ab", mpid="MPID_u", base=(2, -1, 0, 3, 1, -2, 0, 0), job=job, gains=(1, 2, 0, 0, -1, 0, 0, 0),
                      level=7, exp=42, hp=12, at=(3, 9), skills=(1, 0, 2), weapons=(15, 99, 60, 1, 2, 90),
                      items=((3, 20, 0x10), (0, 0, 0), (2, 0, 0)))
    foe = image.unit("PID_P002_foe", level=2)
    image.armies([unit], [foe])
    memory, _process, _clock = open_reader(emulator, image)

    snapshot = memory.read()

    (u,), (enemy,) = snapshot.units, snapshot.enemies
    assert (u.pid, u.name, u.class_name, u.gender) == ("PID_ab", "Umber", "Fighterish", "Female")
    assert u.character == zlib.crc32(b"PID_ab") & 0x7FFFFFFF
    assert u.stats == {"hp": 19, "str": 5, "mag": 3, "dex": 8, "spd": 5, "lck": 0, "def": 5, "res": 3, "mv": 6}
    assert (u.level, u.exp, u.hp, u.x, u.y, u.avatar, u.chapter_only) == (7, 42, 12, 3, 9, False, False)
    assert u.skills == ("Hop", "Heft")
    assert u.weapon_exp == {"sword": 15, "axe": 60, "staff": 90}
    assert [(i.id, i.name, i.uses, i.full, i.equipped) for i in u.items] == [
        (3, "Blade", 20, 35, True), (2, "Relic", 0, 0, False)]
    assert enemy.chapter_only and enemy.gender == ""
    assert memory.emulator.name == "Lime3DS"


@pytest.mark.parametrize(("number", "kind"), [
    (0, "sword"), (1, "lance"), (2, "axe"), (3, "bow"), (4, "tome"), (5, "staff"), (6, "stone"), (7, "stone"),
    (8, "monster"), (10, "item"), (11, ""), (255, "")])
def test_an_items_type(emulator, number, kind):
    image = world()
    image.put(ITEMS + 3 * awakening.ITEM_STRIDE + 0x10, "B", number)
    image.armies([image.unit(items=((3, 20, 0), (9, 5, 0)))])

    (u,) = open_reader(emulator, image)[0].read().units

    assert [i.type for i in u.items] == [kind, ""]  # no record, no type


@pytest.mark.parametrize("asset", range(1, 9))
def test_the_avatars_name_asset_and_flaw(emulator, asset):
    image = world()
    flaw = asset % 8 + 1
    avatar = image.unit("PID_プレイヤー男", base=(10,) * 8, avatar=image.avatar("Zed", asset, flaw))
    image.armies([avatar])

    (u,) = open_reader(emulator, image)[0].read().units

    expected = [10] * 8
    expected[asset - 1] += (5, 2, 2, 2, 2, 4, 2, 2)[asset - 1]
    expected[flaw - 1] -= (3, 1, 1, 1, 1, 2, 1, 1)[flaw - 1]
    assert [u.stats[k] for k in awakening.STAT_ORDER] == expected
    assert (u.name, u.gender, u.avatar) == ("Zed", "Male", True)


@pytest.mark.parametrize(("exp", "rank"), [(0, "E"), (14, "E"), (15, "D"), (34, "D"), (35, "C"), (59, "C"),
                                           (60, "B"), (89, "B"), (90, "A"), (255, "A")])
def test_weapon_ranks(exp, rank):
    assert weapon_rank(exp)[0] == rank


def test_unnamed_things_are_listed_by_number_or_key(emulator):
    image = world()
    image.armies([image.unit(mpid="MPID_missing", skills=(3, 9), items=((9, 5, 0),))])

    (u,) = open_reader(emulator, image)[0].read().units

    assert u.name == "missing"
    assert u.skills == ("Skill 3", "Skill 9")
    assert [(i.name, i.uses, i.full) for i in u.items] == [("Item 9", 5, 5)]


@pytest.mark.parametrize("table", [CHUNK - 40, CHUNK, 2 * CHUNK - 92, TABLE + 4])
@pytest.mark.parametrize("skip", [0x40, 0x0])
def test_the_table_is_found_anywhere_with_either_header(emulator, table, skip):
    image = world()
    image.armies([image.unit()], table=table)

    assert len(open_reader(emulator, image, skip=skip)[0].read().units) == 1


def test_a_table_whose_units_dont_point_back_is_passed_over(emulator):
    image = world()
    decoy = image.unit()
    image.armies([decoy], table=0x1000)
    image.put(decoy - LINEAR + 0x6C, "I", 0)
    image.armies([image.unit(level=9)], table=TABLE)

    assert [u.level for u in open_reader(emulator, image)[0].read().units] == [9]


def test_later_reads_are_cheap_and_follow_the_table_when_it_moves(emulator):
    image = world()
    unit = image.unit(level=3)
    image.armies([unit])
    memory, process, _clock = open_reader(emulator, image)
    memory.read()
    searches = process.searches
    image.put(unit - LINEAR + 0x8D, "B", 4)

    assert memory.read().units[0].level == 4
    assert process.searches == searches

    image.data[TABLE : TABLE + 96] = bytes(96)
    image.armies([unit], table=TABLE + 0x800)
    assert memory.read().units[0].level == 4
    assert process.searches > searches


@pytest.mark.parametrize("broken", ["loop", "back", "previous", "tail"])
def test_a_broken_list_fails_and_waits_before_searching_again(emulator, broken):
    image = world()
    first, second = image.unit(), image.unit()
    image.armies([first, second])
    memory, process, clock = open_reader(emulator, image)
    memory.read()
    good = bytes(image.data)
    at, value = {"loop": (second - LINEAR + 0x0C, first), "back": (second - LINEAR + 0x6C, 0),
                 "previous": (second - LINEAR + 0x08, 0), "tail": (TABLE + 4, first)}[broken]
    image.put(at, "I", value)

    with pytest.raises(GameMemoryError, match="no save is loaded"):
        memory.read()
    searches, reads = process.searches, process.reads
    image.data[:] = good
    with pytest.raises(GameMemoryError):
        memory.read()
    assert (process.searches, process.reads) == (searches, reads)
    clock.now += awakening.RETRY_S
    assert len(memory.read().units) == 2


def test_an_endless_list_stops_at_the_cap(emulator, monkeypatch):
    monkeypatch.setattr(awakening, "MAX_UNITS", 2)
    image = world()
    image.armies([image.unit(), image.unit(), image.unit()])

    with pytest.raises(GameMemoryError):
        open_reader(emulator, image)[0].read()


@pytest.mark.parametrize("change", [{"level": 0}, {"level": 100}, {"mpid": None}])
def test_an_implausible_unit_fails_the_read(emulator, change):
    image = world()
    image.armies([image.unit(**change)])

    with pytest.raises(GameMemoryError, match="doesn't look right"):
        open_reader(emulator, image)[0].read()


def test_no_save_loaded(emulator):
    image = world()
    image.armies()
    memory, process, _clock = open_reader(emulator, image)

    with pytest.raises(GameMemoryError, match="Lime3DS, or no save is loaded"):
        memory.read()
    assert process.closed and memory.emulator is None


def test_the_right_region_is_picked_among_others(emulator):
    others = (Region(0x100000, 0x800, False, True), Region(0x200000, SIZE + 0x100, False, True),
              Region(0x900000, SIZE, False, False))

    assert open_reader(emulator, simple(), others=others)[0].read().units


def test_an_unreadable_piece_is_skipped(emulator, monkeypatch):
    monkeypatch.setattr(system_memory, "SEARCH_CHUNK", CHUNK)
    memory, process, _clock = open_reader(emulator, simple())
    # In the fifth piece of CHUNK; nothing the reader needs is there.
    process.unreadable = [(5 * CHUNK + 0x100, 5 * CHUNK + 0x200)]

    assert memory.read().units


def test_no_emulator_running(monkeypatch):
    monkeypatch.setattr(emulators, "find_processes", lambda names: [])

    with pytest.raises(GameMemoryError, match="Citra, Azahar, Lime3DS, Mandarine, Borked3DS"):
        AwakeningMemory().read()


def test_access_denied(emulator):
    emulator(AccessDenied(5, "no"))

    with pytest.raises(GameMemoryError) as error:
        AwakeningMemory().read()
    assert str(error.value) == MEMORY_ACCESS_HELP.format(emulator="Lime3DS")


def test_close_lets_go_of_the_emulator(emulator):
    memory, process, _clock = open_reader(emulator, simple())
    memory.read()

    memory.close()

    assert process.closed and memory.emulator is None


def test_searches_that_find_nothing_get_further_apart(emulator):
    image = world()
    image.armies([])
    memory, _, clock = open_reader(emulator, image)
    waits = []
    for _ in range(5):
        with pytest.raises(GameMemoryError):
            memory.read()
        waits.append(memory._retry_at - clock.now)
        clock.now = memory._retry_at
    assert waits == [5, 10, 15, 15, 15]
