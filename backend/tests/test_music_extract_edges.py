"""The music importer (gamefiles/extract/music.py) at its edges: damaged streams, packet lengths by TOC, surround
channels, many packets, and banks, themes and tables that aren't there. Synthetic banks, no game audio."""

from __future__ import annotations

import struct

import pytest

from app.gamefiles.extract import music

from test_music_extract import _bank, _ktss, _pages

LEAD = 0x40  # _ktss puts the stream's header after this many bytes


def stream_of(bank: bytes) -> dict:
    [stream] = music._streams(bank)
    return stream


# _streams


def test_a_ktss_marker_with_an_impossible_size_is_skipped():
    real = _ktss(0x11, [bytes([0xF8]) + b"x" * 10])
    too_small = b"KTSS" + struct.pack("<I", 0x10) + bytes(8)
    past_the_end = b"KTSS" + struct.pack("<I", 0x10000) + bytes(8)
    streams = music._streams(too_small + past_the_end + real)
    assert [s["id"] for s in streams] == [0x11]
    assert streams[0]["offset"] == len(too_small) + len(past_the_end) + LEAD


def test_a_stream_too_near_the_start_has_no_id():
    bank = _ktss(0x11, [bytes([0xF8]) + b"x" * 20])[LEAD - 0x10 :]  # only 16 bytes before the header: no room for the id
    assert stream_of(bank)["id"] is None


# _toc_samples: each packet's length at 48 kHz, which sets every page's granule position


@pytest.mark.parametrize(
    ("packet", "samples"),
    [
        (b"", 0),
        (bytes([0 << 3]), 480),  # SILK 10 ms
        (bytes([3 << 3]), 2880),  # SILK 60 ms
        (bytes([12 << 3]), 480),  # hybrid 10 ms
        (bytes([13 << 3]), 960),  # hybrid 20 ms
        (bytes([16 << 3]), 120),  # CELT 2.5 ms
        (bytes([31 << 3]), 960),  # CELT 20 ms
        (bytes([(31 << 3) | 1]), 1920),  # code 1: two frames of equal size
        (bytes([(31 << 3) | 2]), 1920),  # code 2: two frames of different sizes
        (bytes([(16 << 3) | 3, 0x05]), 600),  # code 3: the frame count is in the next byte (5 x 2.5 ms)
        (bytes([(16 << 3) | 3, 0xC7]), 840),  # code 3: the count is the low six bits only (7)
        (bytes([(16 << 3) | 3]), 120),  # code 3 cut short: one frame
    ],
)
def test_packet_lengths_follow_the_toc_byte(packet, samples):
    assert music._toc_samples(packet) == samples


# to_ogg


def test_a_stream_that_isnt_opus_is_refused():
    bank = bytearray(_ktss(0x11, [bytes([0xF8]) + b"x" * 20]))
    bank[LEAD + 0x20] = 0x02
    with pytest.raises(ValueError, match="00000011 is not Opus"):
        music.to_ogg(bytes(bank), stream_of(bytes(bank)), serial=1)


def test_a_stream_with_no_packets_is_refused():
    bank = bytearray(_ktss(0x11, [bytes([0xF8]) + b"x" * 20]))
    struct.pack_into("<I", bank, LEAD + 0x44, 0)  # the header says the audio is 0 bytes long
    bank = bytes(bank)
    with pytest.raises(ValueError, match="00000011 has no audio"):
        music.to_ogg(bank, stream_of(bank), serial=1)


def test_a_zero_size_packet_ends_the_audio():
    good = bytes([0xF8]) + b"a" * 20
    bank = _ktss(0x11, [good, b"", bytes([0xF8]) + b"never"])
    ogg = music.to_ogg(bank, stream_of(bank), serial=1)
    pages = _pages(ogg)
    assert good in ogg and b"never" not in ogg
    assert pages[-1][1] == 960 and pages[-1][0] & 4


def test_a_packet_that_runs_past_the_stream_ends_the_audio():
    good = bytes([0xF8]) + b"a" * 20
    bank = bytearray(_ktss(0x11, [good, bytes([0xF8]) + b"b" * 20]))
    second = LEAD + 0x70 + 8 + len(good)
    struct.pack_into(">I", bank, second, 0x1000)  # says 4 KiB, the stream has 21 bytes left
    ogg = music.to_ogg(bytes(bank), stream_of(bytes(bank)), serial=1)
    assert _pages(ogg)[-1][1] == 960


def test_surround_streams_get_a_channel_mapping():
    bank = bytearray(_ktss(0x11, [bytes([0xF8]) + b"x" * 10]))
    bank[LEAD + 0x29] = 6
    ogg = music.to_ogg(bytes(bank), stream_of(bytes(bank)), serial=1)
    head = _pages(ogg)[0][2]
    at = head.index(b"OpusHead")
    version, channels, preskip, rate, gain, family = struct.unpack_from("<BBHIhB", head, at + 8)
    assert (version, channels, preskip, rate, gain, family) == (1, 6, 312, 48000, 0, 1)
    assert head[at + 19 : at + 21 + 6] == bytes([1, 5, 0, 1, 2, 3, 4, 5])  # one stream, five coupled, channels in order


def test_stereo_streams_have_no_channel_mapping():
    bank = _ktss(0x11, [bytes([0xF8]) + b"x" * 10])
    head = _pages(music.to_ogg(bank, stream_of(bank), serial=1))[0][2]
    at = head.index(b"OpusHead")
    assert head[at + 18] == 0 and len(head) == at + 19  # mapping family 0, nothing after it


def test_long_streams_are_split_into_pages_of_at_most_fifty_packets():
    packets = [bytes([0xF8]) + bytes([n]) * 4 for n in range(120)]
    bank = _ktss(0x11, packets, samples=120 * 960)
    pages = _pages(music.to_ogg(bank, stream_of(bank), serial=9))
    audio = pages[2:]
    assert [granule for _, granule, _ in audio] == [50 * 960, 100 * 960, 120 * 960]
    assert [bool(flags & 4) for flags, _, _ in audio] == [False, False, True]
    sequences = [struct.unpack_from("<I", page, 18)[0] for _, _, page in pages]
    assert sequences == list(range(len(pages)))
    assert {struct.unpack_from("<I", page, 14)[0] for _, _, page in pages} == {9}


def test_big_packets_start_a_new_page_after_about_four_kilobytes():
    packets = [bytes([0xF8]) + b"z" * 1500 for _ in range(5)]
    bank = _ktss(0x11, packets, samples=5 * 960)
    audio = _pages(music.to_ogg(bank, stream_of(bank), serial=1))[2:]
    assert [granule for _, granule, _ in audio] == [3 * 960, 5 * 960]


# _thunder


def test_the_next_theme_is_not_a_thunder_version(monkeypatch):
    streams = music._streams(_bank(0x11, 0x22))
    monkeypatch.setattr(music, "THEMES", {0x11: ("base", "One", "Part I"), 0x22: ("base", "Two", "Part I")})
    assert music._thunder(streams, streams[0]) is None


# extract


class Out:
    def __init__(self):
        self.written: dict = {}

    def binary(self, rel, data, **_):
        self.written[rel] = data

    def json(self, rel, data, **_):
        self.written[rel] = data


class Ctx:
    def __init__(self, romfs, dlc=None, table=None):
        self.dump = type("Dump", (), {"romfs": romfs, "dlc": dlc or {}})()
        self.out = Out()
        self.skipped: list[str] = []
        self._table = table if table is not None else (lambda name, section: [])

    def skip(self, what):
        self.skipped.append(what)

    def log(self, message):
        pass

    def table(self, name, section):
        return self._table(name, section)


def write_bank(root, rel, data):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def test_missing_dlc_and_bank_are_skipped_and_nothing_is_written(tmp_path):
    ctx = Ctx(tmp_path)
    music.extract(ctx)
    assert ctx.skipped == [
        "music: nx/sound/BGM.ktsl2stbin not found",
        "Auxiliary Battle Maps DLC not found: its battle themes (BGM_DLC.ktsl2stbin)",
    ]
    assert ctx.out.written == {}


def test_a_dlc_folder_without_its_bank_is_skipped(tmp_path):
    dlc = tmp_path / "dlc"
    dlc.mkdir()
    ctx = Ctx(tmp_path, dlc={"auxiliary_battle_maps": dlc})
    music.extract(ctx)
    assert "music: BGM_DLC.ktsl2stbin not found" in ctx.skipped


def test_themes_missing_from_their_bank_are_named(tmp_path, monkeypatch):
    write_bank(tmp_path, "nx/sound/BGM.ktsl2stbin", _bank(0x11, 0x12))
    monkeypatch.setattr(music, "THEMES", {0x11: ("base", "One", "Part I"), 0x99: ("base", "Gone", "Part I")})
    monkeypatch.setattr(music, "GAME_MUSIC", {})
    ctx = Ctx(tmp_path)
    music.extract(ctx)
    assert "music: Gone (00000099) not in nx/sound/BGM.ktsl2stbin" in ctx.skipped
    assert [t["id"] for t in ctx.out.written["data/music.json"]["tracks"]] == ["00000011"]


def test_a_battle_maps_to_its_theme_from_the_scenario_table(tmp_path, monkeypatch):
    write_bank(tmp_path, "nx/sound/BGM.ktsl2stbin", _bank(0x11, 0x12, 0x33, 0x34))
    themes = {0x11: ("base", "One", "Part I"), 0x33: ("base", "Three", "Part I")}
    monkeypatch.setattr(music, "THEMES", themes)
    monkeypatch.setattr(music, "GAME_MUSIC", {7: 0x11, 8: 0x33, 9: 0x77})
    byte = music.SCENARIO_MUSIC_BYTE

    def row(value):
        out = bytearray(byte + 1)
        out[byte] = value
        return bytes(out)

    rows = [row(8), row(0), row(9), b"short", row(7)]
    ctx = Ctx(tmp_path, table=lambda name, section: rows)
    music.extract(ctx)
    # Battle 1 has no theme, 2 a theme that isn't taken, 3 a row too short to have the byte.
    assert ctx.out.written["data/music.json"]["scenarios"] == {"0": "00000033", "4": "00000011"}


@pytest.mark.parametrize("error", [KeyError("section"), OSError("no table"), ValueError("bad table")])
def test_an_unreadable_scenario_table_still_writes_the_themes(tmp_path, monkeypatch, error):
    write_bank(tmp_path, "nx/sound/BGM.ktsl2stbin", _bank(0x11, 0x12))
    monkeypatch.setattr(music, "THEMES", {0x11: ("base", "One", "Part I")})

    def table(name, section):
        raise error

    ctx = Ctx(tmp_path, table=table)
    music.extract(ctx)
    data = ctx.out.written["data/music.json"]
    assert [t["id"] for t in data["tracks"]] == ["00000011"] and data["scenarios"] == {}
    assert any(message.startswith(f"music: {music.SCENARIO_FILE} unreadable") for message in ctx.skipped)
