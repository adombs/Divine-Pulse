"""The game-file readers at their edges: LZ4 blocks, NSO executables, G1T textures, sprite tables, the import's output
and fixed_*.bin loading. All on synthetic bytes."""

from __future__ import annotations

import hashlib
from pathlib import Path
import struct
from types import SimpleNamespace

from PIL import Image
import pytest

from app.gamefiles import g1t, nso, rects
from app.gamefiles.extract import data
from app.gamefiles.output import MANIFEST, Output
from test_gamefiles_core import chunked

# --- LZ4 blocks ---


def lz4(literals: bytes, back: int = 0, match: int = 0) -> bytes:
    """One LZ4 sequence: literals, then (when back) a match of `match` bytes `back` bytes back. Lengths of 15 or more
    take extra length bytes, as the format says."""
    lit_nib = min(len(literals), 15)
    out = bytearray()
    extra_lit = b""
    if lit_nib == 15:
        rest = len(literals) - 15
        extra_lit = b"\xff" * (rest // 255) + bytes([rest % 255])
    if not back:
        return bytes([lit_nib << 4]) + extra_lit + literals
    length = match - 4
    match_nib = min(length, 15)
    extra_match = b""
    if match_nib == 15:
        rest = length - 15
        extra_match = b"\xff" * (rest // 255) + bytes([rest % 255])
    out += bytes([(lit_nib << 4) | match_nib]) + extra_lit + literals + struct.pack("<H", back) + extra_match
    return bytes(out)


def test_lz4_literals_only():
    assert nso.lz4_block(lz4(b"hello"), 5) == b"hello"


def test_lz4_long_literal_run_uses_255_bytes():
    text = bytes(range(256)) * 2  # 512 literals: 15 + 255 + 242
    block = lz4(text)
    assert block[1] == 0xFF
    assert nso.lz4_block(block, len(text)) == text


def test_lz4_long_match_and_plain_copy():
    # 8 literals, then a 300-byte match 8 back (overlapping), then a closing literal sequence.
    block = lz4(b"ABCDEFGH", back=8, match=300) + lz4(b"!")
    out = nso.lz4_block(block, 8 + 300 + 1)
    assert out == (b"ABCDEFGH" * 40)[:308] + b"!"
    # A match no longer than its offset is a plain copy.
    assert nso.lz4_block(lz4(b"ABCDEFGH", back=8, match=4), 12) == b"ABCDEFGHABCD"


def test_lz4_rejects_a_match_before_the_start():
    with pytest.raises(ValueError, match="offset"):
        nso.lz4_block(lz4(b"AB", back=5, match=4) + lz4(b"!"), 7)


def test_lz4_rejects_a_zero_offset():
    with pytest.raises(ValueError, match="offset"):
        nso.lz4_block(bytes([0x20]) + b"AB" + b"\0\0", 6)


def test_lz4_rejects_the_wrong_size():
    with pytest.raises(ValueError, match="expected 6"):
        nso.lz4_block(lz4(b"hello"), 6)


# --- NSO executables ---


def make_nso(
    tmp_path: Path, segments: list[bytes], *, compress: bool = False, hashes: bool = True, bad_hash: int | None = None
) -> Path:
    head = bytearray(0x100)
    head[:4] = b"NSO0"
    flags = (0b111 if compress else 0) | (0b111000 if hashes else 0)
    struct.pack_into("<I", head, 0x0C, flags)
    stored_bodies = [lz4(seg) if compress else seg for seg in segments]
    at, memory = 0x100, 0
    for n, (seg, body) in enumerate(zip(segments, stored_bodies, strict=True)):
        struct.pack_into("<III", head, 0x10 + 0x10 * n, at, memory, len(seg))
        struct.pack_into("<I", head, 0x60 + 4 * n, len(body))
        digest = hashlib.sha256(seg).digest()
        if n == bad_hash:
            digest = bytes(32)
        head[0xA0 + 0x20 * n : 0xC0 + 0x20 * n] = digest
        at += len(body)
        memory += 0x100
    path = tmp_path / "main"
    path.write_bytes(bytes(head) + b"".join(stored_bodies))
    return path


def test_nso_rejects_another_file(tmp_path):
    path = tmp_path / "main"
    path.write_bytes(b"MZ" + bytes(0x100))
    with pytest.raises(ValueError, match="not an NSO"):
        nso.Executable(path)


def test_nso_unpacks_compressed_segments(tmp_path):
    main = nso.Executable(make_nso(tmp_path, [b"text" * 4, b"rodata!!", b"data"], compress=True))
    assert main.read(0, 16) == b"text" * 4
    assert main.read(0x100, 8) == b"rodata!!"
    assert main.read(0x200, 4) == b"data"
    assert main.read(0x10, 0xF0) == bytes(0xF0)  # the gap between segments is zeros


def test_nso_skips_hashes_when_the_header_says_so(tmp_path):
    main = nso.Executable(make_nso(tmp_path, [b"T", b"R", b"D"], hashes=False, bad_hash=1))
    assert main.read(0x100, 1) == b"R"


def test_nso_rejects_a_segment_whose_hash_does_not_match(tmp_path):
    main = nso.Executable(make_nso(tmp_path, [b"T", b"R", b"D"], bad_hash=1))
    with pytest.raises(ValueError, match="rodata segment hash mismatch"):
        main.read(0, 1)


@pytest.mark.parametrize(("offset", "size"), [(-1, 1), (0x200, 2), (0x300, 1)])
def test_nso_read_outside_the_module(tmp_path, offset, size):
    main = nso.Executable(make_nso(tmp_path, [b"T", b"R", b"D"]))
    with pytest.raises(IndexError, match="outside the module"):
        main.read(offset, size)


# --- G1T textures ---


def make_g1t(fmt: int, width: int, height: int, pixels: bytes, *, extra: int = 0) -> bytes:
    log2 = (width.bit_length() - 1) | ((height.bit_length() - 1) << 4)
    # An 8-byte texture head; when extra is set, an extended header follows whose first u32 is its own length.
    texture = bytes([0, fmt, log2, 0]) + bytes(4)
    if extra:
        texture += struct.pack("<I", extra) + bytes(extra - 4)
    texture += pixels
    head = b"GT1G0600" + struct.pack("<3I", 0x20 + 4 + len(texture), 0x1C, 1) + b"\0" * 8
    return head + struct.pack("<I", 4) + texture


def test_g1t_rejects_another_file():
    assert not g1t.is_g1t(b"PNG...")
    with pytest.raises(ValueError, match="not a G1T"):
        g1t.header(b"\x89PNG" + bytes(32), 0)


def test_g1t_rejects_an_unsupported_format():
    with pytest.raises(ValueError, match="0x42 is not supported"):
        g1t.texture(make_g1t(0x42, 4, 4, bytes(64)))


@pytest.mark.parametrize("extra", [0x0C, 0x10, 0x14])
def test_g1t_skips_the_extended_header(extra):
    pixels = bytes([30, 20, 10, 255]) * 4  # BGRA
    image = g1t.texture(make_g1t(0x01, 2, 2, pixels, extra=extra))
    assert image.getpixel((1, 1)) == (10, 20, 30, 255)


def test_g1t_other_extra_values_are_not_a_header():
    # Pixels whose first u32 is 7 are pixels, not an extended header's length.
    pixels = struct.pack("<I", 7) + bytes(28)
    fmt, width, height, at = g1t.header(make_g1t(0x01, 4, 2, pixels), 0)
    assert (fmt, width, height) == (0x01, 4, 2)
    assert at == 0x28  # straight after the 8-byte texture head


def test_g1t_bc1_texture_decodes_to_rgba():
    # One BC1 block: both end colours pure red (RGB565 0xF800), every index 0.
    block = struct.pack("<HHI", 0xF800, 0xF800, 0)
    image = g1t.texture(make_g1t(0x59, 4, 4, block))
    assert image.mode == "RGBA" and image.size == (4, 4)
    assert image.getpixel((0, 0)) == (255, 0, 0, 255)


def test_g1t_bc6h_has_no_alpha_but_comes_back_rgba(monkeypatch):
    calls = []

    def frombytes(mode, size, raw, decoder, arg):
        calls.append((mode, size, len(raw), decoder, arg))
        return Image.new(mode, size)

    monkeypatch.setattr(g1t.Image, "frombytes", frombytes)
    image = g1t.texture(make_g1t(0x5E, 8, 4, bytes(32)))
    assert calls == [("RGB", (8, 4), 32, "bcn", 6)]
    assert image.mode == "RGBA"


# --- Sprite rectangle tables ---


class FakeMain:
    def __init__(self, at: int, records: list[tuple[int, ...]]):
        self.at = at
        self.raw = b"".join(rects.RECORD.pack(*r) for r in records)

    def read(self, offset: int, size: int) -> bytes:
        assert offset == self.at
        return self.raw[:size]


def test_rect_table_reads_records():
    records = [(1024, 512, 3, 7, 10, 20, 30, 40), (64, 64, 0, 8, 0, 0, 0, 16)]
    table = rects.table(FakeMain(0x40, records), 0x40, 2)
    assert table[0].box == (10, 20, 40, 60)
    assert table[0].texture == 3 and table[0].id == 7
    assert not table[0].empty
    assert table[1].empty


@pytest.mark.parametrize(
    ("reader", "where"),
    [
        (rects.map_sprites, rects.MAP_SPRITES),
        (rects.battle_ui, rects.BATTLE_UI),
        (rects.icons, (rects.ICONS, rects.ICON_COUNT)),
    ],
)
def test_named_rect_tables_read_their_place(reader, where):
    offset, count = where
    rows = [(0, 0, 0, n, 0, 0, 1, 1) for n in range(count)]
    table = reader(FakeMain(offset, rows))
    assert len(table) == count and table[-1].id == count - 1


# --- The import's output ---


def test_output_refuses_a_file_written_twice(tmp_path):
    out = Output(tmp_path)
    out.json("a/b.json", {"x": 1}, source="test")
    with pytest.raises(ValueError, match="written twice"):
        out.json("a/b.json", {"x": 2}, source="test")


@pytest.mark.parametrize("rel", [MANIFEST, "/abs.json", "../up.json", "a\\b.json"])
def test_output_refuses_paths_outside_its_folder(tmp_path, rel):
    with pytest.raises(ValueError, match="bad output path"):
        Output(tmp_path).json(rel, {}, source="test")
    assert not (tmp_path.parent / "up.json").exists()


def test_output_binary_files_are_kept_as_they_are(tmp_path):
    out = Output(tmp_path)
    out.binary("music/1.ogg", b"OggS\x00rest", kind="audio", source="DATA 1")
    assert (tmp_path / "music" / "1.ogg").read_bytes() == b"OggS\x00rest"
    entry = out.files["music/1.ogg"]
    assert entry == {
        "kind": "audio",
        "bytes": 9,
        "sha256": hashlib.sha256(b"OggS\x00rest").hexdigest(),
        "source": "DATA 1",
    }


# --- fixed_*.bin loading ---


def sections(*bodies: bytes) -> bytes:
    at = 4 + 8 * len(bodies)
    head = struct.pack("<I", len(bodies))
    for body in bodies:
        head += struct.pack("<II", at, len(body))
        at += len(body)
    return head + b"".join(bodies)


def fake_ctx(tmp_path: Path, *, loose: bytes | None = None, entries: dict[int, bytes] | None = None):
    path = None
    if loose is not None:
        path = tmp_path / "fixed_data.bin"
        path.write_bytes(loose)
    entries = entries or {}
    return SimpleNamespace(base=SimpleNamespace(resolve=lambda rel: path, read=lambda entry: entries[entry]))


def test_is_sections_edges():
    good = sections(b"abcd", b"ef")
    assert data._is_sections(good)
    assert not data._is_sections(good[:8])  # too short
    assert not data._is_sections(struct.pack("<I", 0) + bytes(16))  # no sections
    assert not data._is_sections(struct.pack("<I", 64) + bytes(16))  # too many
    assert not data._is_sections(struct.pack("<3I", 1, 8, 4) + bytes(4))  # first section in the header
    assert not data._is_sections(struct.pack("<3I", 1, 12, 100))  # first section past the end


def test_load_prefers_the_loose_patch_file(tmp_path):
    table = sections(b"patched!")
    ctx = fake_ctx(tmp_path, loose=table, entries={6: sections(b"original")})
    assert data.load(ctx, "fixed_data.bin") == table


def test_load_unchunks_a_compressed_entry(tmp_path):
    table = sections(b"\x07" * 200, b"tail")  # compressible, so each stored chunk is smaller than 0x40
    ctx = fake_ctx(tmp_path, entries={6: chunked(table, 0x40)})
    assert data.load(ctx, "fixed_data.bin") == table


def test_load_gives_none_for_something_that_is_not_a_table(tmp_path):
    assert data.load(fake_ctx(tmp_path, entries={6: b"GT1G" + bytes(40)}), "fixed_data.bin") is None
    assert data.load(fake_ctx(tmp_path), "fixed_unknown.bin") is None
