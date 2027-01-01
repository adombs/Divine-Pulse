"""Where Fire Emblem Awakening keeps its armies in a 3DS emulator's memory (citra.py), and how to decode them.

Confirmed on the USA version (title 00040000000A0500) in Lime3DS 2118.2 on Windows, live and on two memory dumps
(the Premonition and the Prologue map). Other versions, regions, updates and systems weren't seen.

- A table of 8 armies, 12 bytes each: head unit, tail unit (both 0 when empty), its index. Army 0 is the player's,
  1 the enemy's. It isn't at a fixed address, so it is found by its shape: indexes 0-7, and units that point back at
  their entry.
- A unit is a linked-list record pointing to its character and class records. A stat on screen is the character's
  base + the class's base + the level-up gains (+ the avatar's asset and flaw); checked on screen for the Prologue's
  units, and maximum HP matches current HP for its enemies too.
- Items and skills are arrays by id (stride 0x38 and 0x1C), found through one of their own identifier strings.
- Names come from the game's own loaded text archive (MESS_ARCHIVE_GameData), in the player's language.

Not known, so not read: pair-up, supports, children, learned but unequipped skills, the convoy, chapter and turn,
deaths, forged items. An item or skill the tables don't name is still listed, by its number.
"""

from __future__ import annotations

import logging
import re
import struct
import time
import zlib
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from ..domain.games import CITRA_FAMILY, EmulatorProgram
from ..domain.units import SkillRank, WeaponKey
from ..system import MEMORY_ACCESS_HELP
from ..system.memory import AccessDenied, ProcessMemory, open_process, search
from . import citra
from .emulators import running
from .fe3h import GameMemoryError

log = logging.getLogger(__name__)

# How long after a search that found nothing before memory is searched again: a search of a game at its title screen
# takes a second or two, so each one that finds nothing makes the next wait longer.
RETRY_S, RETRY_LONGEST_S = 5.0, 15.0
SCAN_CHUNK = 1 << 24
# How far before an identifier string its table is looked for first (seen about 100 KiB before).
NEAR = 1 << 21
MAX_UNITS = 256
MAX_ARCHIVE = 1 << 22

ARMIES = 8
ARMY_SIZE = 12
TABLE_SIZE = ARMIES * ARMY_SIZE
PLAYER, ENEMY = 0, 1
# The indexes 1..7 of the table's entries, 12 bytes apart; the first one is 20 bytes into the table.
TABLE_SHAPE = re.compile(b"".join(bytes((i,)) + rb"\x00.{10}" for i in range(1, 7)) + rb"\x07\x00", re.S)
TABLE_SHAPE_AT = 20

UNIT_SIZE = 0x110
# Unit fields
_PREVIOUS, _NEXT = 0x08, 0x0C
_CHARACTER, _CLASS, _ARMY, _AVATAR = 0x64, 0x68, 0x6C, 0x74
_GAINS = 0x84
_LEVEL, _EXP, _HP, _X, _Y = 0x8D, 0x8E, 0x8F, 0x90, 0x91
_ITEMS = 0xA0
_SKILLS = 0xB4
_WEAPON_EXP = 0xBE
EQUIPPED = 0x10
# Character record: PID and MPID strings, 8 signed base stats.
_PID, _MPID, _CHARACTER_BASE, CHARACTER_SIZE = 0x08, 0x14, 0x1C, 0x24
# Class record: JID and MJID strings, base stats, movement, which weapons it uses.
_JID, _MJID, _CLASS_BASE, _MOVE, _USES, CLASS_SIZE = 0x08, 0x10, 0x18, 0x51, 0x54, 0x5A
# Avatar data: UTF-16 name, then asset and flaw.
_ASSET, _FLAW = 0x1A, 0x1B

ITEM_STRIDE = 0x38
_ITEM_ID, _ITEM_TYPE, _ITEM_USES = 0x0C, 0x10, 0x17
SKILL_STRIDE = 0x1C
_SKILL_ID, _SKILL_NAME = 0x04, 0x08

ARCHIVE_NAME = b"MESS_ARCHIVE_GameData\0"
ARCHIVE_HEADER = 0x20
# (identifier string, its id) the tables are found through, and a neighbour that confirms the item table.
ITEM_KNOWN, ITEM_NEXT = ("IID_鋼の剣", 3), ("IID_銀の剣", 4)
SKILL_KNOWN = ("MRSID_力＋２", 2)

STAT_ORDER = ("hp", "str", "mag", "dex", "spd", "lck", "def", "res")
WEAPONS: tuple[WeaponKey, ...] = ("sword", "lance", "axe", "bow", "tome", "staff")
# An item's type by its number: the six weapon types, Dragonstones and Beaststones, what only monsters use, then the rest.
ITEM_TYPES = (*WEAPONS, "stone", "stone", "monster", "monster", "item")
# What the avatar's asset adds and its flaw takes, in the order their numbers 1-8 name the stat.
ASSET_GAIN = (5, 2, 2, 2, 2, 4, 2, 2)
FLAW_LOSS = (3, 1, 1, 1, 1, 2, 1, 1)
RANKS: tuple[tuple[int, SkillRank], ...] = ((90, "A"), (60, "B"), (35, "C"), (15, "D"), (0, "E"))
CHAPTER_ONLY = re.compile(r"^PID_[A-Z]\d{3}_")
GENDERS = {"男": "Male", "女": "Female"}


@dataclass(frozen=True)
class AwakeningItem:
    id: int
    name: str
    uses: int
    full: int  # 0 for an unbreakable weapon
    equipped: bool
    type: str = ""  # one of ITEM_TYPES, or "" when unknown


@dataclass(frozen=True)
class AwakeningUnit:
    pid: str
    character: int  # a stable number for the PID
    name: str
    class_name: str
    gender: str  # "Male", "Female" or "" when unknown
    level: int
    exp: int
    hp: int  # current
    stats: dict[str, int]  # hp (maximum), str, mag, dex (Skill), spd, lck, def, res, mv
    skills: tuple[str, ...]
    weapon_exp: dict[WeaponKey, int]  # only the weapons the class uses
    items: tuple[AwakeningItem, ...]
    x: int
    y: int
    avatar: bool
    chapter_only: bool  # a stand-in for one chapter (the Premonition's Chrom), not the player's own unit


@dataclass(frozen=True)
class AwakeningSnapshot:
    units: tuple[AwakeningUnit, ...]  # the player's army, in the game's order
    enemies: tuple[AwakeningUnit, ...]


def weapon_rank(exp: int) -> tuple[SkillRank, int]:
    """The rank a weapon's experience gives, and the experience gained within it."""
    return next((rank, exp - least) for least, rank in RANKS if exp >= least)


class _Stale(Exception):
    """What was found isn't there any more (or never was): search again."""


@dataclass
class _Tables:
    fcram: citra.Fcram
    armies: int
    items: int
    skills: int
    archive: int
    header: bytes  # the archive's header and name, to notice it has gone
    text: dict[str, str]


class AwakeningMemory:
    """Finds Awakening in a running 3DS emulator and reads both armies.

    The tables are found once and checked cheaply on every read; memory is searched again only when a check fails,
    and after a search that found nothing not before RETRY_S (longer each time, up to RETRY_LONGEST_S).
    """

    def __init__(self, emulators: tuple[EmulatorProgram, ...] = CITRA_FAMILY,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.emulators = emulators
        self.emulator: EmulatorProgram | None = None
        self._clock = clock
        self._process: ProcessMemory | None = None
        self._tables: _Tables | None = None
        self._retry_at: float | None = None
        self._wait = RETRY_S
        self._why = ""

    def close(self) -> None:
        self._disconnect()
        self._retry_at, self._wait = None, RETRY_S

    def read(self) -> AwakeningSnapshot:
        try:
            if self._tables is not None and self._process is not None and self._process.alive():
                try:
                    return self._snapshot(self._tables)
                except _Stale:
                    pass
            self._disconnect()
            if self._retry_at is not None and self._clock() < self._retry_at:
                raise GameMemoryError(self._why)
            return self._find()
        except (OSError, struct.error, IndexError) as exc:
            self.close()
            raise GameMemoryError("Lost contact with the game. Retrying…") from exc

    def _disconnect(self) -> None:
        if self._process is not None:
            self._process.close()
        self._process, self._tables, self.emulator = None, None, None

    # Finding

    def _find(self) -> AwakeningSnapshot:
        found = running(self.emulators)
        if not found:
            listed = ", ".join(e.name for e in self.emulators)
            raise GameMemoryError(f"No 3DS emulator is running. Start Fire Emblem Awakening in one of: {listed}.")
        denied = searched = None
        problem = ""
        for emulator, pid in found:
            try:
                process = open_process(pid)
            except AccessDenied:
                denied = denied or emulator
                continue
            except OSError:
                continue
            searched = searched or emulator
            started = self._clock()
            try:
                for tables in self._candidates(process):
                    try:
                        snapshot = self._snapshot(tables)
                    except _Stale:
                        continue
                    except GameMemoryError as exc:
                        problem = str(exc)
                        continue
                    self._process, self._tables, self.emulator = process, tables, emulator
                    self._retry_at, self._wait = None, RETRY_S
                    log.info("Reading Awakening from %s (process %d, found in %.2f s)", emulator.name, pid,
                             self._clock() - started)
                    return snapshot
            except BaseException:
                process.close()
                raise
            process.close()
        if searched is None:
            if denied is not None:
                raise GameMemoryError(MEMORY_ACCESS_HELP.format(emulator=denied.name))
            raise GameMemoryError("Lost contact with the game. Retrying…")
        self._why = problem or (
            f"Fire Emblem Awakening isn't open in {searched.name}, or no save is loaded yet. Load a save in the game.")
        if denied is not None and not problem:
            self._why = MEMORY_ACCESS_HELP.format(emulator=denied.name)
        self._retry_at = self._clock() + self._wait
        self._wait = min(self._wait + RETRY_S, RETRY_LONGEST_S)
        raise GameMemoryError(self._why)

    def _candidates(self, process: ProcessMemory) -> Iterator[_Tables]:
        """Every army table with units in the player's army, with the name tables of the same memory."""
        for start, _end in citra.fcram_regions(process):
            names: dict[int, tuple | None] = {}
            scan = citra.Fcram(process, start)
            for address, data in scan.chunks(SCAN_CHUNK, TABLE_SIZE):
                m = TABLE_SHAPE.search(data)
                while m is not None:
                    if m.start() < SCAN_CHUNK + TABLE_SHAPE_AT:  # later ones belong to the next piece
                        at = address - scan.linear + m.start() - TABLE_SHAPE_AT  # from the region's start
                        for skip in citra.STARTS:
                            fcram = citra.Fcram(process, start + skip)
                            armies = fcram.linear + at - skip
                            if at < skip or armies % 4 or not self._armies(fcram, armies)[PLAYER][0]:
                                continue
                            if skip not in names:
                                names[skip] = self._name_tables(fcram)
                            if names[skip] is not None:
                                yield _Tables(fcram, armies, *names[skip])
                    m = TABLE_SHAPE.search(data, m.start() + 1)

    def _armies(self, fcram: citra.Fcram, address: int) -> list[tuple[int, int]]:
        """(head, tail) of the 8 armies, all empty when this isn't the table."""
        nothing = [(0, 0)] * ARMIES
        data = fcram.read(address, TABLE_SIZE)
        if data is None:
            return nothing
        armies = []
        for i in range(ARMIES):
            head, tail, index = struct.unpack_from("<IIH", data, i * ARMY_SIZE)
            if index != i or bool(head) != bool(tail):
                return nothing
            if head:
                if any(p % 4 or not fcram.holds(p, UNIT_SIZE) for p in (head, tail)):
                    return nothing
                back = fcram.read(head + _ARMY, 4)
                if back is None or struct.unpack("<I", back)[0] != address + i * ARMY_SIZE:
                    return nothing
            armies.append((head, tail))
        return armies

    def _name_tables(self, fcram: citra.Fcram) -> tuple[int, int, int, bytes, dict[str, str]] | None:
        """(items, skills, archive, its header, its texts), or None if one isn't there."""
        items = self._table_by(fcram, ITEM_KNOWN, ITEM_STRIDE, 0, _ITEM_ID, "<H", self._is_item_table)
        if items is None:
            return None
        skills = self._table_by(fcram, SKILL_KNOWN, SKILL_STRIDE, _SKILL_NAME, _SKILL_ID, "<I", self._is_skill_table)
        if skills is None:
            return None
        for host in search(fcram.process, fcram.host, citra.FCRAM_SIZE, ARCHIVE_NAME):
            address = fcram.linear + host - fcram.host - ARCHIVE_HEADER
            text = self._archive(fcram, address)
            if text:
                header = fcram.read(address, ARCHIVE_HEADER + len(ARCHIVE_NAME))
                return items, skills, address, header, text
        return None

    def _table_by(self, fcram: citra.Fcram, known: tuple[str, int], stride: int, pointer_at: int, id_at: int,
                  id_format: str, check: Callable[[citra.Fcram, int], bool]) -> int | None:
        """The start of the table with an entry for `known` (string, id): a pointer to the string at +`pointer_at`."""
        name, number = known
        pattern = b"\0" + name.encode("shift-jis") + b"\0"
        strings = [h + 1 - fcram.host for h in search(fcram.process, fcram.host, citra.FCRAM_SIZE, pattern)]
        # Near each string first; the whole memory only if that finds nothing.
        for near in (True, False):
            for at in strings:
                low, size = (max(0, at - NEAR), min(at, NEAR)) if near else (0, citra.FCRAM_SIZE)
                pointer = struct.pack("<I", fcram.linear + at)
                for host in search(fcram.process, fcram.host + low, size, pointer, 4):
                    entry = fcram.linear + host - fcram.host - pointer_at
                    data = fcram.read(entry + id_at, struct.calcsize(id_format))
                    if data is None or struct.unpack(id_format, data)[0] != number:
                        continue
                    base = entry - number * stride
                    if check(fcram, base):
                        return base
        return None

    def _is_item_table(self, fcram: citra.Fcram, base: int) -> bool:
        return all(self._item_record(fcram, base, number, name) is not None for name, number in (ITEM_KNOWN, ITEM_NEXT))

    def _is_skill_table(self, fcram: citra.Fcram, base: int) -> bool:
        number = SKILL_KNOWN[1]
        return (self._skill_key(fcram, base, number) == SKILL_KNOWN[0]
                and all(self._skill_key(fcram, base, n) is not None for n in (number - 1, number + 1)))

    def _item_record(self, fcram: citra.Fcram, base: int, number: int, name: str | None = None) -> bytes | None:
        data = fcram.read(base + number * ITEM_STRIDE, ITEM_STRIDE)
        if data is None or struct.unpack_from("<H", data, _ITEM_ID)[0] != number:
            return None
        iid = self._string(fcram, struct.unpack_from("<I", data)[0])
        if iid is None or not iid.startswith("IID_") or (name is not None and iid != name):
            return None
        return data

    def _skill_key(self, fcram: citra.Fcram, base: int, number: int) -> str | None:
        data = fcram.read(base + number * SKILL_STRIDE, SKILL_STRIDE)
        if data is None or struct.unpack_from("<I", data, _SKILL_ID)[0] != number:
            return None
        key = self._string(fcram, struct.unpack_from("<I", data, _SKILL_NAME)[0])
        return key if key is not None and key.startswith("MRSID_") else None

    def _archive(self, fcram: citra.Fcram, address: int) -> dict[str, str]:
        """The texts of the archive starting at `address`, by key; empty if it isn't one."""
        header = fcram.read(address, ARCHIVE_HEADER)
        if header is None:
            return {}
        size, data_size, pointers, labels = struct.unpack_from("<4I", header)
        table = data_size + pointers * 4
        keys = table + labels * 8
        if not (0 < labels and ARCHIVE_HEADER + keys < size <= MAX_ARCHIVE):
            return {}
        body = fcram.read(address + ARCHIVE_HEADER, size - ARCHIVE_HEADER)
        if body is None:
            return {}
        texts = {}
        for i in range(labels):
            text_at, key_at = struct.unpack_from("<2I", body, table + i * 8)
            key_end = body.find(b"\0", keys + key_at)
            end = text_at
            while end + 1 < data_size and body[end : end + 2] != b"\0\0":
                end += 2
            if key_end < 0 or end + 1 >= data_size:
                continue
            key = body[keys + key_at : key_end].decode("shift-jis", "replace")
            texts[key] = body[text_at:end].decode("utf-16-le", "replace")
        return texts

    # Reading

    def _snapshot(self, tables: _Tables) -> AwakeningSnapshot:
        fcram = tables.fcram
        if (fcram.read(tables.archive, len(tables.header)) != tables.header
                or not self._is_item_table(fcram, tables.items) or not self._is_skill_table(fcram, tables.skills)):
            raise _Stale
        armies = self._armies(fcram, tables.armies)
        if not armies[PLAYER][0]:
            raise _Stale
        units, enemies = (
            tuple(self._unit(tables, data) for data in self._army(tables, army, *armies[army]))
            for army in (PLAYER, ENEMY))
        return AwakeningSnapshot(units, enemies)

    def _army(self, tables: _Tables, army: int, head: int, tail: int) -> list[bytes]:
        """The unit records of one army, in list order; _Stale if the list doesn't hold together."""
        records: list[bytes] = []
        seen: set[int] = set()
        previous, address = 0, head
        entry = tables.armies + army * ARMY_SIZE
        while address:
            if address in seen or len(records) >= MAX_UNITS or address % 4:
                raise _Stale
            data = tables.fcram.read(address, UNIT_SIZE)
            if (data is None or struct.unpack_from("<I", data, _PREVIOUS)[0] != previous
                    or struct.unpack_from("<I", data, _ARMY)[0] != entry):
                raise _Stale
            seen.add(address)
            records.append(data)
            previous, address = address, struct.unpack_from("<I", data, _NEXT)[0]
        if previous != tail:
            raise _Stale
        return records

    def _string(self, fcram: citra.Fcram, address: int) -> str | None:
        """The NUL-ended Shift-JIS string at `address`."""
        if not fcram.holds(address):
            return None
        data = fcram.read(address, min(96, fcram.linear + citra.FCRAM_SIZE - address))
        if data is None or (end := data.find(b"\0")) <= 0:
            return None
        try:
            return data[:end].decode("shift-jis")
        except UnicodeDecodeError:
            return None

    def _unit(self, tables: _Tables, data: bytes) -> AwakeningUnit:
        fcram = tables.fcram
        character_at, class_at, avatar_at = (struct.unpack_from("<I", data, o)[0] for o in (_CHARACTER, _CLASS, _AVATAR))
        level = data[_LEVEL]
        character = fcram.read(character_at, CHARACTER_SIZE)
        job = fcram.read(class_at, CLASS_SIZE)
        if character is None or job is None or not 1 <= level <= 99:
            raise _bad_unit()
        pid = self._string(fcram, struct.unpack_from("<I", character, _PID)[0])
        jid = self._string(fcram, struct.unpack_from("<I", job, _JID)[0])
        mjid = self._string(fcram, struct.unpack_from("<I", job, _MJID)[0])
        uses = job[_USES : _USES + len(WEAPONS)]
        if (pid is None or not pid.startswith("PID_") or jid is None or not jid.startswith("JID_")
                or mjid is None or not mjid.startswith("MJID_") or any(u > 1 for u in uses) or job[_MOVE] > 20):
            raise _bad_unit()

        base = zip(struct.unpack_from("<8b", character, _CHARACTER_BASE), struct.unpack_from("<8b", job, _CLASS_BASE),
                   struct.unpack_from("<8b", data, _GAINS))
        values = [sum(parts) for parts in base]
        if avatar_at:
            avatar = fcram.read(avatar_at, _FLAW + 1)
            if avatar is None:
                raise _bad_unit()
            name = avatar[:_ASSET].decode("utf-16-le", "replace").split("\0")[0]
            for number, change, sign in ((avatar[_ASSET], ASSET_GAIN, 1), (avatar[_FLAW], FLAW_LOSS, -1)):
                if 1 <= number <= len(change):
                    values[number - 1] += sign * change[number - 1]
        else:
            mpid = self._string(fcram, struct.unpack_from("<I", character, _MPID)[0])
            if mpid is None or not mpid.startswith("MPID_"):
                raise _bad_unit()
            name = tables.text.get(mpid) or mpid.removeprefix("MPID_")
        if not name:
            raise _bad_unit()
        stats = {key: max(0, value) for key, value in zip(STAT_ORDER, values)}
        stats["mv"] = job[_MOVE]
        gender = GENDERS.get(pid[-1], "") if avatar_at else ""

        return AwakeningUnit(
            pid=pid,
            character=zlib.crc32(pid.encode("utf-8")) & 0x7FFFFFFF,
            name=name,
            class_name=tables.text.get(mjid) or mjid.removeprefix("MJID_"),
            gender=gender or GENDERS.get(jid[-1], ""),
            level=level,
            exp=min(data[_EXP], 99),
            hp=data[_HP],
            stats=stats,
            skills=tuple(self._skill_name(tables, n) for n in struct.unpack_from("<5H", data, _SKILLS) if n),
            weapon_exp={w: data[_WEAPON_EXP + i] for i, w in enumerate(WEAPONS) if uses[i]},
            items=tuple(self._item(tables, *slot) for slot in struct.iter_unpack("<HBB", data[_ITEMS : _ITEMS + 20])
                        if slot[0]),
            x=data[_X],
            y=data[_Y],
            avatar=bool(avatar_at),
            chapter_only=CHAPTER_ONLY.match(pid) is not None,
        )

    def _skill_name(self, tables: _Tables, number: int) -> str:
        key = self._skill_key(tables.fcram, tables.skills, number)
        return (tables.text.get(key) if key else None) or f"Skill {number}"

    def _item(self, tables: _Tables, number: int, uses: int, flags: int) -> AwakeningItem:
        equipped = bool(flags & EQUIPPED)
        record = self._item_record(tables.fcram, tables.items, number)
        if record is None:  # a forged weapon, perhaps: not known
            return AwakeningItem(number, f"Item {number}", uses, uses, equipped)
        key = self._string(tables.fcram, struct.unpack_from("<I", record, 4)[0])
        name = (tables.text.get(key) if key else None) or f"Item {number}"
        kind = record[_ITEM_TYPE]
        return AwakeningItem(number, name, uses, record[_ITEM_USES], equipped,
                             ITEM_TYPES[kind] if kind < len(ITEM_TYPES) else "")


def _bad_unit() -> GameMemoryError:
    return GameMemoryError("A unit in the game's memory doesn't look right. Retrying…")
