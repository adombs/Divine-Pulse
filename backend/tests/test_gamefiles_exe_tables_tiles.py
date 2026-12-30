"""Which icons the exe_tables family writes, skips and reports, on a made-up game (no game data in the repo).

The sprite selectors are tested in test_gamefiles_exe_tables.py; these tests cover what happens to the tiles they pick:
rectangles outside the atlas, transparent tiles, missing tables and text, the Cindered Shadows atlas, and the item
icon index written to data/exe/item-icons.json.
"""

from __future__ import annotations

import json

from PIL import Image

from app.gamefiles import rects
from app.gamefiles.extract import exe_tables
from app.gamefiles.output import Output

SIZE = 64
OPAQUE = (0, 0)  # an 8x8 tile with visible pixels
CLEAR = (40, 0)  # an 8x8 tile with nothing visible
TABLE_SIZE = 600  # past the highest sprite these tests use (the gambits' 0x23D)


def texture() -> Image.Image:
    image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    image.paste((200, 40, 40, 255), (0, 0, 32, SIZE))
    return image


class Atlas:
    """Textures 1 and 2 of the icon atlas; any other texture isn't in it (the real reader raises ValueError)."""

    def __init__(self):
        self.textures = {1: texture(), 2: texture()}
        self.calls: list[int] = []

    def __call__(self, n: int) -> Image.Image:
        self.calls.append(n)
        if n not in self.textures:
            raise ValueError(f"no texture {n}")
        return self.textures[n]


def rect(texture_index: int, at: tuple[int, int], w: int = 8, h: int = 8) -> rects.Rect:
    return rects.Rect(SIZE, SIZE, texture_index, 0, at[0], at[1], w, h)


EMPTY = rects.Rect(SIZE, SIZE, 1, 0, 0, 0, 0, 0)


def icon_table(entries: dict[int, rects.Rect], size: int = TABLE_SIZE) -> list[rects.Rect]:
    return [entries.get(sprite, EMPTY) for sprite in range(size)]


class Base:
    """The game's file system, as far as the DLC atlas lookup needs it."""

    def __init__(self, dlc: bool):
        self.dlc = dlc

    def resolve(self, path: str) -> bool:
        return self.dlc and path == exe_tables.DLC_ATLAS

    def read_file(self, path: str) -> bytes:
        assert self.resolve(path)
        return b"dlc atlas"


class FakeContext:
    def __init__(self, tmp_path, tables=None, text=None, dlc=False):
        self.out = Output(tmp_path / "out")
        self.skipped: list[str] = []
        self.logs: list[str] = []
        self.base = Base(dlc)
        self._tables = tables or {}
        self._text = text

    def table(self, name: str, section: int) -> list[bytes]:
        if (name, section) not in self._tables:
            raise FileNotFoundError(f"nx/data/{name}")
        return self._tables[(name, section)]

    def text(self) -> list[list[str]]:
        if self._text is None:
            raise FileNotFoundError("msgdata")
        return self._text

    def skip(self, what: str) -> None:
        self.skipped.append(what)

    def log(self, message: str) -> None:
        self.logs.append(message)


def written(ctx: FakeContext, folder: str) -> list[str]:
    prefix = f"images/icons/{folder}/"
    return sorted(rel[len(prefix) :] for rel in ctx.out.files if rel.startswith(prefix))


def item_row(skill: int, crest: int = 0x56) -> bytes:
    data = bytearray(24)
    data[5], data[9] = skill, crest
    return bytes(data)


def ability_row(icon_index: int) -> bytes:
    data = bytearray(16)
    data[8] = icon_index
    return bytes(data)


def battalion_row(rank: int, flags: int = 0) -> bytes:
    data = bytearray(0x30)
    data[0x26], data[0x28] = rank, flags
    return bytes(data)


def gambit_row(effect: int, magic: bool = False) -> bytes:
    data = bytearray(24)
    data[4], data[0x16] = effect, int(magic)
    return bytes(data)


# --- _crop -----------------------------------------------------------------------------------------------------------


def test_crop_refuses_empty_rectangles_and_ones_past_the_texture():
    image = texture()
    assert exe_tables._crop(image, rect(1, (0, 0), w=0)) is None
    assert exe_tables._crop(image, rect(1, (0, 0), h=0)) is None
    assert exe_tables._crop(image, rect(1, (60, 0))) is None  # 4 px past the right edge
    assert exe_tables._crop(image, rect(1, (0, 60))) is None  # 4 px past the bottom
    assert exe_tables._crop(image, rect(1, (56, 56))).size == (8, 8)  # exactly at the corner


# --- abilities -------------------------------------------------------------------------------------------------------


def ability_context(tmp_path, dlc: bool) -> tuple[FakeContext, list[rects.Rect]]:
    base = rects.ABILITY_ICON_BASE
    rows = [ability_row(0), ability_row(1), ability_row(2), ability_row(238), ability_row(239)]
    table = icon_table(
        {
            base + 0: rect(2, OPAQUE),  # written
            base + 1: rect(1, OPAQUE),  # ability icons are only on texture 2
            base + 2: rect(2, CLEAR),  # nothing visible
        }
    )
    return FakeContext(tmp_path, {("fixed_skill.bin", 0): rows}, dlc=dlc), table


def test_ability_icons_need_texture_2_and_visible_pixels(tmp_path):
    ctx, table = ability_context(tmp_path, dlc=False)
    exe_tables._abilities(ctx, table, Atlas())
    assert written(ctx, "abilities") == ["0.png"]
    assert ctx.out.files["images/icons/abilities/0.png"]["source"] == (
        f"DATA {exe_tables.ICON_ATLAS} texture 2 sprite {rects.ABILITY_ICON_BASE} icon index 0"
    )
    assert ctx.skipped == ["ability icons for the Cindered Shadows abilities: 700_patch atlas is missing"]


def test_cindered_shadows_ability_icons_come_from_the_dlc_atlas(tmp_path, monkeypatch):
    dlc = Image.new("RGBA", (2048, 1024), (0, 0, 0, 0))
    x, y = exe_tables.DLC_ABILITY_TILES[238]
    dlc.paste((40, 40, 200, 255), (x, y, x + exe_tables.DLC_TILE, y + exe_tables.DLC_TILE))
    opened = []

    def fake_texture(data: bytes, n: int) -> Image.Image:
        opened.append((data, n))
        return dlc

    monkeypatch.setattr(exe_tables.g1t, "texture", fake_texture)
    ctx, table = ability_context(tmp_path, dlc=True)
    exe_tables._abilities(ctx, table, Atlas())

    assert opened == [(b"dlc atlas", 1)]
    # Ability 3 (icon index 238) has a visible tile; ability 4 (239) is blank in this atlas, so it is left out.
    assert written(ctx, "abilities") == ["0.png", "3.png"]
    entry = ctx.out.files["images/icons/abilities/3.png"]
    assert (entry["width"], entry["height"]) == (exe_tables.DLC_TILE, exe_tables.DLC_TILE)
    assert entry["source"] == f"{exe_tables.DLC_ATLAS} texture 1 ({x},{y}) icon index 238"
    assert ctx.skipped == []


def test_ability_icons_without_the_skill_table_are_reported(tmp_path):
    ctx = FakeContext(tmp_path)
    exe_tables._abilities(ctx, icon_table({}), Atlas())
    assert ctx.skipped == ["ability icons: nx/data/fixed_skill.bin is missing"]
    assert not ctx.out.files


# --- crests ----------------------------------------------------------------------------------------------------------


def test_crest_icons_skip_rectangles_that_do_not_fit(tmp_path):
    base = rects.CREST_ICON_BASE
    table = icon_table({base + 0: rect(1, OPAQUE), base + 1: rect(1, (60, 0)), base + 21: rect(1, (8, 8))})
    atlas = Atlas()
    ctx = FakeContext(tmp_path)
    exe_tables._crests(ctx, table, atlas)
    # Crest 1 runs past the texture and the other 19 rectangles are empty.
    assert written(ctx, "crests") == ["0.png", "21.png"]
    assert set(atlas.calls) == {1}
    assert ctx.out.files["images/icons/crests/21.png"]["source"] == (
        f"DATA {exe_tables.ICON_ATLAS} texture 1 sprite {base + 21} (crest id 21)"
    )


# --- battalions ------------------------------------------------------------------------------------------------------


def test_battalion_icons_skip_missing_textures_and_blank_tiles(tmp_path):
    rows = [battalion_row(0), battalion_row(4), battalion_row(2), battalion_row(0, flags=8)]
    sprites = [exe_tables.battalion_sprite_id(row) for row in rows]
    assert sprites == [0x22B, 0x237, 0x233, 0x22E]
    table = icon_table(
        {
            0x22B: rect(1, OPAQUE),
            0x237: rect(3, OPAQUE),  # a texture the atlas doesn't have
            0x233: rect(1, CLEAR),
            0x22E: rect(2, (8, 8)),
        }
    )
    ctx = FakeContext(tmp_path, {("fixed_data.bin", 11): rows})
    exe_tables._battalions(ctx, table, Atlas())
    assert written(ctx, "battalions") == ["0.png", "3.png"]
    assert ctx.out.files["images/icons/battalions/3.png"]["source"] == (
        f"DATA {exe_tables.ICON_ATLAS} texture 2 sprite {0x22E} (battalion 3)"
    )


def test_battalion_icons_past_the_icon_table_are_left_out(tmp_path):
    ctx = FakeContext(tmp_path, {("fixed_data.bin", 11): [battalion_row(4)]})
    exe_tables._battalions(ctx, icon_table({}, size=0x237), Atlas())
    assert not ctx.out.files and not ctx.skipped


def test_battalion_icons_without_the_data_table_are_reported(tmp_path):
    ctx = FakeContext(tmp_path)
    exe_tables._battalions(ctx, icon_table({}), Atlas())
    assert ctx.skipped == ["battalion icons: nx/data/fixed_data.bin is missing"]


# --- gambits ---------------------------------------------------------------------------------------------------------


def test_gambit_icons_skip_blank_rows_and_cut_each_sprite_once(tmp_path):
    rows = [bytes(24), gambit_row(6), gambit_row(6), gambit_row(1), gambit_row(6, magic=True)]
    assert [exe_tables.gambit_sprite_id(row) for row in rows[1:]] == [0x23B, 0x23B, 0x23D, 0x23C]
    table = icon_table({0x23B: rect(1, OPAQUE), 0x23D: rect(1, CLEAR), 0x23C: rect(5, OPAQUE)})
    atlas = Atlas()
    ctx = FakeContext(tmp_path, {("fixed_data.bin", exe_tables.GAMBIT_SECTION): rows})
    exe_tables._gambits(ctx, table, atlas)
    # Gambits 1 and 2 share one tile; 3's is blank, 4's texture is missing and the blank row 0 is no gambit.
    assert written(ctx, "gambits") == ["1.png", "2.png"]
    assert atlas.calls == [1, 1, 5]  # one cut per sprite, not per gambit
    assert (
        ctx.out.files["images/icons/gambits/1.png"]["pixels"] == ctx.out.files["images/icons/gambits/2.png"]["pixels"]
    )


def test_gambit_icons_without_the_data_table_are_reported(tmp_path):
    ctx = FakeContext(tmp_path)
    exe_tables._gambits(ctx, icon_table({}), Atlas())
    assert ctx.skipped == ["gambit icons: nx/data/fixed_data.bin is missing"]


# --- items -----------------------------------------------------------------------------------------------------------

WEAPONS = [item_row(0), item_row(0)]  # a sword (0x1FC), then the one named "Broken Sword" (0x21D) when names exist
SPELLS = [bytes(24), item_row(5)]  # a blank row, then sprite 0x202
ITEMS = [item_row(10)]  # sprite 0x1D7


def item_tables() -> dict:
    return {
        ("fixed_data.bin", exe_tables.WEAPON_SECTION): WEAPONS,
        ("fixed_data.bin", exe_tables.SPELL_SECTION): SPELLS,
        ("fixed_data.bin", exe_tables.ITEM_SECTION): ITEMS,
    }


def weapon_names(*names: str) -> list[list[str]]:
    return [[], [], [""] * (exe_tables.WEAPON_NAME + exe_tables.WEAPON_FIRST_ID) + list(names)]


ITEM_RECTS = {0x1FC: rect(1, OPAQUE), 0x21D: rect(2, OPAQUE), 0x202: rect(1, CLEAR), 0x1D7: rect(3, OPAQUE)}


def test_item_icons_are_indexed_by_item_id_and_cut_once_per_sprite(tmp_path):
    ctx = FakeContext(tmp_path, item_tables(), text=weapon_names("Iron Sword", "Broken Sword"))
    kinds = exe_tables._items(ctx, icon_table(ITEM_RECTS), Atlas())
    assert kinds == {
        "weapons": {"10": 0x1FC, "11": 0x21D},  # weapon ids start at 10
        "spells": {"1": 0x202},  # the blank row 0 is no spell
        "items": {"1000": 0x1D7},  # item ids start at 1000
    }
    assert ctx.skipped == ["equipment icons: nx/data/fixed_data.bin is missing"]
    # Item icons keep transparent tiles (a cut-out spell icon is still its icon); 0x1D7's texture is missing.
    assert written(ctx, "items-native") == ["1fc.png", "202.png", "21d.png"]
    assert ctx.out.files["images/icons/items-native/21d.png"]["source"] == (
        f"DATA {exe_tables.ICON_ATLAS} texture 2 sprite {0x21D}"
    )


def test_item_icons_without_weapon_names_use_the_intact_sprite(tmp_path):
    ctx = FakeContext(tmp_path, item_tables(), text=None)
    kinds = exe_tables._items(ctx, icon_table(ITEM_RECTS), Atlas())
    assert kinds["weapons"] == {"10": 0x1FC, "11": 0x1FC}
    assert any("no weapon names" in line for line in ctx.logs)


def test_item_sprites_past_the_icon_table_are_left_out(tmp_path):
    ctx = FakeContext(tmp_path, item_tables(), text=weapon_names("Iron Sword", "Broken Sword"))
    kinds = exe_tables._items(ctx, icon_table(ITEM_RECTS, size=0x200), Atlas())
    assert kinds == {"weapons": {"10": 0x1FC}, "spells": {}, "items": {"1000": 0x1D7}}
    assert written(ctx, "items-native") == ["1fc.png"]


# --- the whole family ------------------------------------------------------------------------------------------------


def test_extract_writes_every_kind_and_the_item_icon_index(tmp_path, monkeypatch):
    entries = {
        rects.ABILITY_ICON_BASE: rect(2, OPAQUE),
        rects.CREST_ICON_BASE: rect(1, OPAQUE),
        0x22B: rect(1, OPAQUE),
        0x23B: rect(1, OPAQUE),
        **ITEM_RECTS,
    }
    table = icon_table(entries)
    monkeypatch.setattr(exe_tables.rects, "icons", lambda main: table)
    monkeypatch.setattr(exe_tables, "_atlas", lambda ctx: Atlas())
    tables = {
        **item_tables(),
        ("fixed_skill.bin", 0): [ability_row(0)],
        ("fixed_data.bin", 11): [battalion_row(0)],
        ("fixed_data.bin", exe_tables.GAMBIT_SECTION): [gambit_row(6)],
    }
    ctx = FakeContext(tmp_path, tables, text=weapon_names("Iron Sword", "Broken Sword"))
    ctx.main = object()
    exe_tables.extract(ctx)

    for folder, files in {
        "abilities": ["0.png"],
        "crests": ["0.png"],
        "battalions": ["0.png"],
        "gambits": ["0.png"],
        "items-native": ["1fc.png", "202.png", "21d.png"],
    }.items():
        assert written(ctx, folder) == files, folder
    index = json.loads((ctx.out.root / "data/exe/item-icons.json").read_text(encoding="utf-8"))
    assert index == {"items": {"1000": 0x1D7}, "spells": {"1": 0x202}, "weapons": {"10": 0x1FC, "11": 0x21D}}
    assert ctx.out.files["data/exe/item-icons.json"]["kind"] == "json"
