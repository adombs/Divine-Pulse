"""The portraits extractor when parts of a dump are missing, Cindered Shadows faces after the base pack, a character's
extra looks and generic numbering: synthetic rows and fake archives, no game data."""

from __future__ import annotations

import json
from pathlib import Path
import struct
from types import SimpleNamespace

from PIL import Image
import pytest

from app.gamefiles.extract import portraits
from app.gamefiles.output import Output

from test_gamefiles_portraits import person_row, portrait_row


def pack(*items: bytes) -> bytes:
    """A pack as pack_items reads it: u32 count, then count x (offset, size), then the items."""
    head = 4 + 8 * len(items)
    table, body = [], b""
    for item in items:
        table.append(struct.pack("<II", head + len(body), len(item)))
        body += item
    return struct.pack("<I", len(items)) + b"".join(table) + body


class Ctx(SimpleNamespace):
    """The parts of Context the portraits step uses, with skip and log recorded."""

    def __init__(self, base, out=None, text=None):
        super().__init__(base=base, out=out, skipped=[], logged=[])
        if text is not None:
            self.text = text

    def skip(self, what: str) -> None:
        self.skipped.append(what)

    def log(self, message: str) -> None:
        self.logged.append(message)


def base_archive(read=None, files: dict[str, Path] | None = None):
    files = files or {}

    def fail(entry):
        raise OSError("DATA1.bin is unreadable")

    return SimpleNamespace(read=read or fail, resolve=lambda rel: files.get(str(rel)))


# load_faces


def test_unreadable_base_face_pack_is_skipped_and_loads_nothing():
    ctx = Ctx(base_archive())
    assert portraits.load_faces(ctx) is None
    assert ctx.skipped == [f"base face pack (DATA entry {portraits.FACE_ENTRY}): DATA1.bin is unreadable"]


def test_a_damaged_base_face_pack_is_skipped_too():
    ctx = Ctx(base_archive(read=lambda entry: b"\x05\0\0\0"))  # says 5 items, has no table
    assert portraits.load_faces(ctx) is None
    assert ctx.skipped[0].startswith(f"base face pack (DATA entry {portraits.FACE_ENTRY}):")


def test_a_dump_without_cindered_shadows_has_only_the_base_faces():
    ctx = Ctx(base_archive(read=lambda entry: pack(b"a", b"b")))
    faces = portraits.load_faces(ctx)
    assert faces is not None and len(faces) == 2 and faces.dlc == []
    assert ctx.skipped == [f"Cindered Shadows faces ({portraits.DLC_FACES} not in this dump)"]


def test_cindered_shadows_faces_follow_the_base_pack(tmp_path, monkeypatch):
    dlc = tmp_path / "dlc.bin"
    dlc.write_bytes(pack(b"x", b"y", b"z"))
    ctx = Ctx(base_archive(read=lambda entry: pack(b"a", b"b"), files={portraits.DLC_FACES: dlc}))
    faces = portraits.load_faces(ctx)
    assert ctx.skipped == []
    assert len(faces) == 5
    assert faces.source(1) == f"DATA {portraits.FACE_ENTRY} item 1"
    assert faces.source(2) == f"{portraits.DLC_FACES} item 0"
    assert faces.source(4) == f"{portraits.DLC_FACES} item 2"

    decoded = []
    monkeypatch.setattr(portraits, "maybe_unchunk", lambda item: item)
    monkeypatch.setattr(portraits.g1t, "texture", lambda data, n: decoded.append(data) or data)
    assert faces.image(0) == b"a"
    assert faces.image(3) == b"y"
    assert decoded == [b"a", b"y"]


# string_table


@pytest.mark.parametrize("error", [OSError("no msgdata"), IndexError("list index out of range"), ValueError("bad"),
                                   struct.error("unpack requires a buffer")])
def test_unreadable_text_is_skipped_and_names_stay_empty(error):
    def text(language):
        raise error

    ctx = Ctx(base_archive(), text=text)
    assert portraits.string_table(ctx) is None
    assert ctx.skipped == [f"names (msgdata: {error})"]
    assert portraits.text_at(None, portraits.NAME_BASE) == ""


def test_the_string_table_is_the_third_text_file():
    ctx = Ctx(base_archive(), text=lambda language: [["a"], ["b"], ["names"]])
    assert portraits.string_table(ctx) == ["names"]
    assert ctx.skipped == []


# extract


def test_a_dump_without_the_person_table_writes_nothing(tmp_path):
    out = Output(tmp_path / "out")
    ctx = Ctx(base_archive(), out=out)
    portraits.extract(ctx)
    assert ctx.skipped == [f"{portraits.PERSON_TABLE} is not in this dump"]
    assert not out.files
    assert not (out.root / "data/portraits.json").exists()


def test_faces_that_cannot_load_stop_the_step_before_writing(tmp_path, monkeypatch):
    table = tmp_path / "person.bin"
    table.write_bytes(b"synthetic")
    monkeypatch.setattr(portraits.tables, "rows", lambda data, section: [])
    monkeypatch.setattr(portraits, "load_faces", lambda ctx: None)
    out = Output(tmp_path / "out")
    portraits.extract(Ctx(base_archive(files={portraits.PERSON_TABLE: table}), out=out))
    assert not (out.root / "data/portraits.json").exists()
    assert not out.files


class FakeFaces:
    def __init__(self, count: int):
        self.count, self.dlc = count, []

    def __len__(self):
        return self.count

    def source(self, index):
        return f"synthetic face {index}"

    def image(self, index):
        return Image.new("RGBA", (2, 2), (index, 0, 0, 255))


def run_extract(tmp_path, monkeypatch, people, assets, rows, *, strings=None, named=(0,), faces=8):
    table = tmp_path / "person.bin"
    table.write_bytes(b"synthetic")
    sections = {portraits.PEOPLE: people, portraits.ASSETS: assets, portraits.PORTRAITS: rows}
    monkeypatch.setattr(portraits.tables, "rows", lambda data, section: sections[section])
    monkeypatch.setattr(portraits, "load_faces", lambda ctx: FakeFaces(faces))
    monkeypatch.setattr(portraits, "string_table", lambda ctx: strings)
    monkeypatch.setattr(portraits, "APP_PORTRAITS", "byleth_m:0")
    monkeypatch.setattr(portraits, "FOLLOW_UP_LOOKS", {})
    monkeypatch.setattr(portraits, "NAMED_IDS", tuple(named))
    out = Output(tmp_path / "out")
    portraits.extract(Ctx(base_archive(files={portraits.PERSON_TABLE: table}), out=out))
    return out, json.loads((out.root / "data/portraits.json").read_text(encoding="utf-8"))


def test_a_characters_extra_looks_are_written_beside_parts_one_and_two(tmp_path, monkeypatch):
    # Asset row: slot 0 = an extra look (3), slot 2 = Part II (1), slot 4 = Part I (0), slot 6 = another extra (2).
    assets = [struct.pack("<9h", 3, 0, 1, 0, 0, 0, 2, 0, 0)]
    rows = [portrait_row(0), portrait_row(1), portrait_row(2), portrait_row(3)]
    strings = [""] * (portraits.NAME_BASE + 5)
    strings[portraits.NAME_BASE + 4] = "Hilda"
    out, data = run_extract(tmp_path, monkeypatch, [person_row(0, name=4)], assets, rows, strings=strings)
    entry = data["characters"]["0"]
    assert entry["name"] == "Hilda"
    assert entry["part1"] == "images/portraits/characters/0.png"
    assert entry["part2"] == "images/portraits/characters/0-part2.png"
    assert "extras" not in entry  # the extra looks are files, not listed
    assert "images/portraits/characters/0-3.png" in out.files
    assert "images/portraits/characters/0-2.png" in out.files


def test_a_named_character_with_no_valid_face_is_left_out(tmp_path, monkeypatch):
    # Part I points at portrait 1, whose face index (9) is past the 8 faces there are.
    assets = [struct.pack("<9h", -1, 0, -1, 0, 1, 0, -1, 0, 0)]
    rows = [portrait_row(0), portrait_row(9)]
    out, data = run_extract(tmp_path, monkeypatch, [person_row(0)], assets, rows)
    assert data["characters"] == {}
    assert not any(path.startswith("images/portraits/characters/") for path in out.files)


def test_named_ids_past_the_table_and_people_without_an_asset_row_are_skipped(tmp_path, monkeypatch):
    assets = [struct.pack("<9h", -1, 0, -1, 0, 0, 0, -1, 0, 0)]
    people = [person_row(0), person_row(7)]  # the second points at an asset row that isn't there
    out, data = run_extract(tmp_path, monkeypatch, people, assets, [portrait_row(0)], named=(0, 1, 50))
    assert list(data["characters"]) == ["0"]


def test_generic_portraits_are_numbered_per_class_and_gender_with_the_class_name(tmp_path, monkeypatch):
    people = [person_row(0)] + [person_row(1, cls=2, gender=1)] * 3
    assets = [struct.pack("<9h", -1, 0, -1, 0, 0, 0, -1, 0, 0), struct.pack("<9h", -1, 0, -1, 0, 1, 0, -1, 0, 0)]
    # Portraits 1 to 3 run from the generic start (1); 3's face (99) is past the 99 faces there are, so it is skipped
    # and not numbered.
    rows = [portrait_row(0), portrait_row(4), portrait_row(5), portrait_row(99)]
    strings = [""] * (portraits.CLASS_NAME_BASE + 3)
    strings[portraits.CLASS_NAME_BASE + 2] = "Myrmidon"
    out, data = run_extract(tmp_path, monkeypatch, people, assets, rows, strings=strings, faces=99)
    (group,) = data["generic"]
    assert group["class"] == 2 and group["gender"] == 1 and group["class_name"] == "Myrmidon"
    assert group["files"] == ["images/portraits/generic/2-1-01.png", "images/portraits/generic/2-1-02.png"]
    assert not any("/3/" in path or path.endswith("-03.png") for path in out.files)
