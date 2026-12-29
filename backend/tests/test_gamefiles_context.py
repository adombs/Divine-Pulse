"""The Context every game-file extractor shares, and run(), on a made-up RomFS and stand-in extractors: no game data."""

from __future__ import annotations

from pathlib import Path
import struct
import sys
from types import ModuleType, SimpleNamespace

import pytest

from app.gamefiles import extract, msgdata
from app.gamefiles.archive import Archive
from app.gamefiles.dump import GameDump
from app.gamefiles.extract import ENGLISH, FAMILIES, Context
from app.gamefiles.output import Output


def romfs(root: Path) -> Path:
    """The smallest RomFS Archive accepts: an empty DATA0/DATA1 pair."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "DATA0.bin").write_bytes(b"")
    (root / "DATA1.bin").write_bytes(b"")
    return root


def table_file(*rows: bytes) -> bytes:
    """A fixed_*.bin file with one table section holding these rows."""
    stride = len(rows[0])
    header = bytearray(0x40)
    header[:4] = b"\x00\x19\x12\x16"
    struct.pack_into("<II", header, 4, len(rows), stride)
    section = bytes(header) + b"".join(rows)
    return struct.pack("<III", 1, 12, len(section)) + section


def context(tmp_path: Path, **dump) -> tuple[Context, list[str]]:
    logged: list[str] = []
    ctx = Context(GameDump(romfs=romfs(tmp_path / "romfs"), **dump), Output(tmp_path / "out"), log=logged.append)
    return ctx, logged


def test_skip_records_what_was_skipped_and_logs_it(tmp_path):
    ctx, logged = context(tmp_path)
    ctx.skip("Cindered Shadows faces")
    assert ctx.skipped == ["Cindered Shadows faces"]
    assert logged == ["  skipped: Cindered Shadows faces"]


def test_dlc_is_an_archive_only_for_a_dlc_the_dump_has(tmp_path):
    dlc = romfs(tmp_path / "dlc")
    ctx, _ = context(tmp_path, dlc={"cindered_shadows": dlc})
    found = ctx.dlc("cindered_shadows")
    assert isinstance(found, Archive) and found.romfs == dlc
    assert ctx.dlc("new_attire") is None


def test_main_is_none_without_an_exefs_or_its_main_file(tmp_path):
    ctx, _ = context(tmp_path)
    assert ctx.main is None
    exefs = tmp_path / "exefs"
    exefs.mkdir()
    ctx, _ = context(tmp_path, exefs=exefs)
    assert ctx.main is None  # the folder is there, its main isn't


def test_table_reads_the_newest_patchs_rows(tmp_path):
    ctx, _ = context(tmp_path)
    data = ctx.dump.romfs / "nx" / "data"
    data.mkdir(parents=True)
    (data / "fixed_test.bin").write_bytes(table_file(b"old!", b"rows"))
    patch = ctx.dump.romfs / "patch4" / "nx" / "data"
    patch.mkdir(parents=True)
    (patch / "fixed_test.bin").write_bytes(table_file(b"new!", b"rows", b"more"))
    assert ctx.table("fixed_test.bin", 0) == [b"new!", b"rows", b"more"]


def test_a_table_the_dump_lacks_raises_for_the_extractor_to_report(tmp_path):
    ctx, _ = context(tmp_path)
    with pytest.raises(FileNotFoundError):
        ctx.table("fixed_missing.bin", 0)


def test_msgdata_is_the_loose_file_when_there_is_one(tmp_path):
    ctx, _ = context(tmp_path)
    loose = ctx.dump.romfs / msgdata.MSGDATA
    loose.parent.mkdir(parents=True)
    loose.write_bytes(b"loose text")
    assert ctx.msgdata == b"loose text"


def test_msgdata_falls_back_to_data_entry_0(tmp_path):
    ctx, _ = context(tmp_path)
    read: list[int] = []
    ctx.__dict__["base"] = SimpleNamespace(resolve=lambda rel: None, read=lambda entry: read.append(entry) or b"entry 0")
    assert ctx.msgdata == b"entry 0"
    assert read == [0]


def test_text_is_parsed_once_per_language_and_shared(tmp_path, monkeypatch):
    calls: list[int] = []
    monkeypatch.setattr(msgdata, "files", lambda data, language: calls.append(language) or [[f"lang {language}"]])
    ctx, _ = context(tmp_path)
    ctx.__dict__["msgdata"] = b"text"
    assert ctx.text() == [[f"lang {ENGLISH}"]]
    assert ctx.text(ENGLISH) == [[f"lang {ENGLISH}"]]
    assert ctx.text(0) == [["lang 0"]]
    assert calls == [ENGLISH, 0]
    assert set(ctx.shared["_text"]) == {ENGLISH, 0}


def fake_family(name: str, files: int, skips: tuple[str, ...] = ()):
    module = ModuleType(f"{extract.__name__}.{name}")

    def run(ctx: Context) -> None:
        for n in range(files):
            ctx.out.json(f"data/{name}-{n}.json", {"n": n}, source="synthetic")
        for what in skips:
            ctx.skip(what)

    module.extract = run
    return module


def test_run_counts_each_familys_files_and_skips_in_order(tmp_path, monkeypatch):
    for name, files, skips in (("text", 2, ()), ("data", 1, ("supports",)), ("portraits", 0, ("faces", "names"))):
        monkeypatch.setitem(sys.modules, f"{extract.__name__}.{name}", fake_family(name, files, skips))
    ctx, logged = context(tmp_path)
    ctx.skip("before the run")
    summary = extract.run(ctx, only=["portraits", "text", "data"])
    assert list(summary) == ["text", "data", "portraits"]  # FAMILIES order, not the order asked
    assert summary == {
        "text": {"files": 2, "skipped": []},
        "data": {"files": 1, "skipped": ["supports"]},
        "portraits": {"files": 0, "skipped": ["faces", "names"]},
    }
    assert [line for line in logged if line.endswith(":")] == ["text:", "data:", "portraits:"]


def test_run_without_a_filter_runs_every_family(tmp_path, monkeypatch):
    for name in FAMILIES:
        monkeypatch.setitem(sys.modules, f"{extract.__name__}.{name}", fake_family(name, 1))
    ctx, _ = context(tmp_path)
    summary = extract.run(ctx)
    assert list(summary) == list(FAMILIES)
    assert all(entry == {"files": 1, "skipped": []} for entry in summary.values())
