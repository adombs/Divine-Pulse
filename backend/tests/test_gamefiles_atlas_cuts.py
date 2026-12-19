"""The importer's atlas cuts on made-up textures (no game data in the repo): the icons family's weapon, skill, rank and
house pictures, the terrain grids of maps.json, and the map sprite atlases with data/class-sprites.json.

The pixel helpers (glyph, trim_banner, headless, decode_grid) have their own tests in test_gamefiles_icons.py and
test_gamefiles_map.py; these cover what gets cut, written, skipped and indexed.
"""

from __future__ import annotations

import json
import struct

from PIL import Image
import pytest

from app.gamefiles import rects
from app.gamefiles.extract import icons
from app.gamefiles.extract import map as maps
from app.gamefiles.output import Output

DARK, LIGHT = (40, 40, 40, 255), (230, 230, 230, 255)


class FakeContext:
    def __init__(self, tmp_path, *, base=None, dlc=None, tables=None, main=None):
        self.out = Output(tmp_path / "out")
        self.skipped: list[str] = []
        self.base = base
        self._dlc = dlc
        self._tables = tables or {}
        self.main = main

    def dlc(self, name: str):
        return self._dlc if name == "cindered_shadows" else None

    def table(self, name: str, section: int) -> list[bytes]:
        if (name, section) not in self._tables:
            raise FileNotFoundError(f"nx/data/{name}")
        return self._tables[(name, section)]

    def skip(self, what: str) -> None:
        self.skipped.append(what)

    def log(self, message: str) -> None:
        pass


def files(ctx: FakeContext, prefix: str) -> list[str]:
    return sorted(rel[len(prefix) :] for rel in ctx.out.files if rel.startswith(prefix))


def read_json(ctx: FakeContext, rel: str):
    return json.loads((ctx.out.root / rel).read_text(encoding="utf-8"))


# --- icons -----------------------------------------------------------------------------------------------------------


def icon_textures(*, blank_skill: str | None = None) -> dict[int, Image.Image]:
    """Texture 0 with a light mark in every weapon tile and skill box (but blank_skill's), texture 2, and texture 8
    with an opaque picture in every house banner's search box."""
    tex0 = Image.new("RGBA", (1024, 1024), DARK)
    for x, y in icons.WEAPONS.values():
        tex0.paste(LIGHT, (x + 30, y + 30, x + 60, y + 60))
    for name, (x0, y0, x1, y1) in icons.SKILLS.items():
        if name != blank_skill:
            tex0.paste(LIGHT, (x0 + 20, y0 + 20, x1 - 20, y1 - 20))
    tex2 = Image.new("RGBA", (2048, 2048), DARK)
    tex8 = Image.new("RGBA", (2048, 2048), (0, 0, 0, 0))
    for x0, y0, x1, y1 in icons.BANNERS.values():
        tex8.paste((120, 30, 30, 255), (x0 + 10, y0 + 10, x1 - 10, y1 - 10))
    return {0: tex0, 2: tex2, icons.HOUSE_TEXTURE: tex8}


def dlc_texture() -> Image.Image:
    image = Image.new("RGBA", (2048, 1024), (0, 0, 0, 0))
    x0, y0, x1, y1 = icons.DLC_BANNER
    image.paste((200, 170, 40, 255), (x0 + 5, y0 + 5, x1 - 5, y1 - 5))
    return image


class IconArchive:
    def __init__(self, dlc: bool):
        self.dlc = dlc

    def read(self, entry: int) -> bytes:
        assert entry == icons.ICONS
        return b"icon atlas"

    def resolve(self, path: str) -> bool:
        return self.dlc and path == icons.DLC_ATLAS

    def read_file(self, path: str) -> bytes:
        assert self.resolve(path)
        return b"dlc atlas"


def icon_context(tmp_path, monkeypatch, *, dlc: bool, blank_skill: str | None = None) -> FakeContext:
    textures = icon_textures(blank_skill=blank_skill)

    def texture(data: bytes, n: int) -> Image.Image:
        if data == b"dlc atlas":
            assert n == icons.DLC_TEXTURE
            return dlc_texture()
        assert data == b"icon atlas"
        return textures[n]

    monkeypatch.setattr(icons.g1t, "texture", texture)
    return FakeContext(tmp_path, base=IconArchive(dlc))


def test_icons_writes_every_picture_and_the_index(tmp_path, monkeypatch):
    ctx = icon_context(tmp_path, monkeypatch, dlc=True)
    icons.extract(ctx)

    assert files(ctx, "images/icons/weapons/") == sorted(f"{name}.png" for name in icons.WEAPONS)
    assert files(ctx, "images/icons/skills/") == sorted(f"{name}.png" for name in icons.SKILLS)
    assert files(ctx, "images/icons/items/") == ["potion.png", "shield.png", "sword.png"]
    assert files(ctx, "images/icons/combat-arts/") == sorted(f"{name}.png" for name in icons.COMBAT_ARTS)
    assert files(ctx, "images/icons/magic/") == ["black.png", "white.png"]
    assert files(ctx, "images/icons/ranks/") == sorted(f"{icons.rank_file(rank)}.png" for rank in icons.RANKS)
    assert "b-plus.png" in files(ctx, "images/icons/ranks/") and "s-plus.png" in files(ctx, "images/icons/ranks/")
    assert files(ctx, "images/houses/") == sorted(f"{name}.png" for name in [*icons.BANNERS, "ashen-wolves"])
    assert "images/icons/equip-mark.png" in ctx.out.files
    assert ctx.skipped == []

    # Weapon and skill glyphs are 64 px wide, the 48 px tiles 48 x 48, the rank letters their own size.
    assert ctx.out.files["images/icons/weapons/sword.png"]["width"] == icons.GLYPH_SIZE
    assert ctx.out.files["images/icons/skills/riding.png"]["width"] == icons.GLYPH_SIZE
    entry = ctx.out.files["images/icons/combat-arts/bow.png"]
    assert (entry["width"], entry["height"]) == (icons.ICON_SIZE, icons.ICON_SIZE)
    entry = ctx.out.files["images/icons/ranks/a.png"]
    assert (entry["width"], entry["height"]) == icons.RANK_SIZE
    # A house picture is cropped to its opaque pixels and never taller than HOUSE_HEIGHT.
    assert ctx.out.files["images/houses/church-of-seiros.png"]["height"] == icons.HOUSE_HEIGHT
    assert ctx.out.files["images/houses/army-player.png"]["height"] < icons.HOUSE_HEIGHT
    assert ctx.out.files["images/houses/ashen-wolves.png"]["source"] == (
        f"{icons.DLC_ATLAS} texture {icons.DLC_TEXTURE} rect {icons.DLC_BANNER}"
    )

    # Only the pictures the frontend looks up by name are in data/icons.json.
    assert read_json(ctx, "data/icons.json") == {
        "icons": {
            "items/sword": {"path": "images/icons/items/sword.png"},
            "items/shield": {"path": "images/icons/items/shield.png"},
            "items/potion": {"path": "images/icons/items/potion.png"},
            "magic/black": {"path": "images/icons/magic/black.png"},
            "magic/white": {"path": "images/icons/magic/white.png"},
        }
    }


def test_icons_without_the_dlc_atlas_skip_only_the_ashen_wolves(tmp_path, monkeypatch):
    ctx = icon_context(tmp_path, monkeypatch, dlc=False)
    icons.extract(ctx)
    assert files(ctx, "images/houses/") == sorted(f"{name}.png" for name in icons.BANNERS)
    assert ctx.skipped == [f"houses/ashen-wolves: {icons.DLC_ATLAS} is not in this dump"]


def test_a_skill_symbol_with_no_visible_glyph_is_skipped_and_reported(tmp_path, monkeypatch):
    ctx = icon_context(tmp_path, monkeypatch, dlc=True, blank_skill="flying")
    icons.extract(ctx)
    assert files(ctx, "images/icons/skills/") == ["authority.png", "heavy-armor.png", "riding.png"]
    assert ctx.skipped == [f"skill icon flying: no visible glyph at {icons.SKILLS['flying']}"]
    # A weapon tile is written even when blank: the weapons have no such check.
    assert len(files(ctx, "images/icons/weapons/")) == len(icons.WEAPONS)


# --- terrain grids ---------------------------------------------------------------------------------------------------


def grid(tiles: dict[tuple[int, int], int]) -> bytes:
    body = bytearray(maps.GRID * maps.GRID * 2)
    for (x, y), terrain in tiles.items():
        body[(y * maps.GRID + x) * 2] = terrain
    return bytes(maps.HEADER) + bytes(body)


class GridArchive:
    """Archive entries by map id (entry FIRST_TERRAIN_ENTRY + map id) as (data, compressed)."""

    def __init__(self, entries: dict[int, tuple[bytes, bool]], maps_count: int):
        self.entries = entries
        self.count = maps.FIRST_TERRAIN_ENTRY + maps_count
        self.reads: list[int] = []

    def entry_info(self, entry: int):
        data, compressed = self.entries.get(entry - maps.FIRST_TERRAIN_ENTRY, (b"", False))
        return 0, len(data), 0, compressed

    def read(self, entry: int, patched: bool = True) -> bytes:
        assert patched is False  # the grids are read unpatched
        self.reads.append(entry - maps.FIRST_TERRAIN_ENTRY)
        return self.entries[entry - maps.FIRST_TERRAIN_ENTRY][0]


def test_archive_grids_keep_only_uncompressed_terrain_grids():
    archive = GridArchive(
        {
            0: (grid({(0, 0): 2, (1, 0): 3}), False),
            1: (grid({(0, 0): 2}), True),  # compressed
            2: (grid({(0, 0): 2})[:-2], False),  # the wrong size
            3: (grid({(0, 0): maps.TERRAIN_IDS}), False),  # a terrain id the game doesn't have
            4: (grid({(0, 1): 5}), False),
            9: (grid({(0, 0): 2}), False),  # past the archive's last entry
        },
        maps_count=5,
    )
    assert maps.archive_grids(archive) == {0: [[2, 3]], 4: [[0], [5]]}
    assert archive.reads == [0, 3, 4]  # compressed and wrong-sized entries aren't even read


def scenario_row(map_id: int) -> bytes:
    return bytes(maps.SCENARIO_MAP_BYTE) + bytes([map_id]) + bytes(13)


def test_maps_numbers_the_cindered_shadows_grids_from_38_and_keeps_the_base_game_s(tmp_path):
    base = GridArchive({0: (grid({(0, 0): 2}), False), 38: (grid({(0, 0): 7}), False)}, maps_count=40)
    dlc = GridArchive({0: (grid({(0, 0): 8}), False), 1: (grid({(0, 0): 9}), False)}, maps_count=2)
    tables = {(maps.SCENARIO_FILE, 0): [scenario_row(0), scenario_row(39), scenario_row(12)]}
    ctx = FakeContext(tmp_path, base=base, dlc=dlc, tables=tables)
    grids = maps.maps(ctx)

    # The base game's map 38 wins over the DLC's first grid; the DLC's second grid becomes map 39.
    assert grids == {0: [[2]], 38: [[7]], 39: [[9]]}
    assert read_json(ctx, "data/maps.json") == {
        "maps": {"0": ["02"], "38": ["07"], "39": ["09"]},
        "scenarios": {"0": 0, "1": 39},  # scenario 2's map 12 has no grid
    }
    assert ctx.skipped == []


def test_maps_without_the_dlc_say_so(tmp_path):
    base = GridArchive({0: (grid({(0, 0): 2}), False)}, maps_count=1)
    ctx = FakeContext(tmp_path, base=base)
    assert maps.maps(ctx) == {0: [[2]]}
    assert ctx.skipped == [
        "Cindered Shadows DLC not found: maps 38-41 left out",
        f"{maps.SCENARIO_FILE} not found: no scenario -> map table",
    ]
    assert read_json(ctx, "data/maps.json") == {"maps": {"0": ["02"]}, "scenarios": {}}


# --- map sprites -----------------------------------------------------------------------------------------------------

HEAD_SLOTS = range(maps.CHARACTER_HEAD, maps.MOUNT_SLOT)  # character, class and generic heads, Byleth's green heads
SLOT_COUNT = rects.MAP_SPRITES[1]


def body_slot(sprite_id: int, colour: int = 0) -> int:
    return maps.BODY_SLOT + 4 * sprite_id + colour


def class_head_slot(sprite_id: int, colour: int = 0) -> int:
    return maps.CLASS_HEAD + 4 * (sprite_id - maps.FIRST_SPRITE) + colour


def sprite_slots(*, empty: set[int] = frozenset()) -> list[rects.Rect]:
    """Every slot a visible 32 x 32 picture (heads 20 x 20) at the texture's corner, but the empty ones."""
    out = []
    for slot in range(SLOT_COUNT):
        size = maps.HEAD_SIZE if slot in HEAD_SLOTS else maps.SPRITE_SIZE
        out.append(rects.Rect(64, 64, 0, slot + 1, 0, 0, 0 if slot in empty else size, size))
    return out


def classdata(*sprites: tuple[int, int]) -> list[bytes]:
    """fixed_classdata.bin section 0 rows with the male and female sprite ids at +8 and +10."""
    rows = []
    for male, female in sprites:
        row = bytearray(16)
        struct.pack_into("<HH", row, 8, male, female)
        rows.append(bytes(row))
    return rows


def sprite_context(tmp_path, monkeypatch, slots: list[rects.Rect], rows: list[bytes]) -> FakeContext:
    texture = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    texture.paste((50, 90, 200, 255), (0, 0, 32, 32))

    class SpriteArchive:
        def read(self, entry: int) -> bytes:
            assert entry == maps.SPRITES
            return b"sprites"

    monkeypatch.setattr(maps.rects, "map_sprites", lambda main: slots)
    monkeypatch.setattr(maps.g1t, "texture", lambda data, n: texture)
    return FakeContext(tmp_path, base=SpriteArchive(), tables={("fixed_classdata.bin", 0): rows}, main=object())


def test_class_sprites_index_only_rows_and_heads_that_exist(tmp_path, monkeypatch):
    rows = classdata(
        (0, 0),  # Noble and Commoner (0, 1) take a character's body with the head off
        (0, 0),
        (100, 101),
        (116, 0),  # mounted
        (100, 0),  # shares sprite 100 with class 2
        (50, 0),  # not a generic map sprite id
        (102, 0),  # its body slots are empty
        (103, 0),  # its head slots are empty
    )
    empty = {body_slot(102, c) for c in range(4)} | {class_head_slot(103, c) for c in range(4)}
    ctx = sprite_context(tmp_path, monkeypatch, sprite_slots(empty=empty), rows)
    maps.class_sprites(ctx)
    index = read_json(ctx, "data/class-sprites.json")

    classes = index["classes"]
    assert classes["2"]["m"] == classes["4"]["m"] != classes["2"]["f"]
    assert index["mounted"] == [classes["3"]["m"]]
    assert "5" not in classes and "6" not in classes and "7" in classes
    assert set(classes["0"]) == set(classes["1"]) == {"m", "f"}
    assert len(index["characters"]) == maps.CHARACTERS
    assert set(index["looks"]["green"]["characters"]) == {"0", "1"}
    assert index["character_classes"] == {"35": {"51": index["character_classes"]["35"]["51"]}}
    assert index["armies"] == ["player", "enemy", "ally", "third"]

    # Every row the index names is in the atlas, and the atlas is one row per index row.
    named = [
        *(r for genders in classes.values() for r in genders.values()),
        *index["characters"].values(),
        *(r for genders in index["finished_classes"].values() for r in genders.values()),
        *(r for by_class in index["character_classes"].values() for r in by_class.values()),
        *index["looks"]["green"]["characters"].values(),
        *index["mounted"],
    ]
    assert max(named) == index["rows"] - 1 and min(named) >= 0
    width, height = index["cell"]
    assert (width, height) == (maps.SPRITE_SIZE, maps.SPRITE_SIZE + maps.SPRITE_TOP)
    atlas = ctx.out.files["images/map/class-sprites.png"]
    assert (atlas["width"], atlas["height"]) == (width * len(maps.ARMIES), height * index["rows"])

    # The same for heads: a class head takes a row per army after its first.
    heads = index["heads"]
    class_heads = index["class_heads"]
    assert "7" not in class_heads and "6" in class_heads
    assert class_heads["2"]["m"] == class_heads["4"]["m"]
    head_rows = [
        heads["m"],
        heads["f"],
        *heads["characters"].values(),
        *(r + len(maps.ARMIES) - 1 for genders in class_heads.values() for r in genders.values()),
        *index["looks"]["green"]["heads"].values(),
    ]
    assert max(head_rows) == heads["rows"] - 1
    sheet = ctx.out.files["images/map/map-heads.png"]
    assert (sheet["width"], sheet["height"]) == (maps.HEAD_SIZE, maps.HEAD_SIZE * heads["rows"])
    assert ctx.skipped == []


def test_class_sprites_draw_mounted_bodies_on_their_mount(tmp_path, monkeypatch):
    """A mounted class's cell is the mount with the rider over it; a plain one is the body alone."""
    slots = sprite_slots()
    # Give the first mount slot its own colour so the cell shows whether it was drawn.
    mount = maps.MOUNT_SLOT + 4 * maps.MOUNTED.index(116)
    texture = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    texture.paste((50, 90, 200, 255), (0, 0, 32, 32))
    texture.paste((10, 200, 10, 255), (32, 32, 64, 64))
    slots[mount] = rects.Rect(64, 64, 0, mount + 1, 32, 32, 32, 32)
    slots[body_slot(116)] = rects.Rect(64, 64, 0, body_slot(116) + 1, 0, 0, 16, 32)  # a narrow rider
    slots[body_slot(100)] = rects.Rect(64, 64, 0, body_slot(100) + 1, 0, 0, 16, 32)
    ctx = sprite_context(tmp_path, monkeypatch, slots, classdata((0, 0), (0, 0), (100, 0), (116, 0)))
    monkeypatch.setattr(maps.g1t, "texture", lambda data, n: texture)
    maps.class_sprites(ctx)
    index = read_json(ctx, "data/class-sprites.json")
    atlas = Image.open(ctx.out.root / "images/map/class-sprites.png")
    w, h = index["cell"]

    def pixel(row: int, x: int) -> tuple[int, int, int, int]:
        return atlas.getpixel((x, row * h + maps.SPRITE_TOP + 10))

    plain, mounted = index["classes"]["2"]["m"], index["classes"]["3"]["m"]
    assert pixel(plain, 24)[3] == 0  # right of the narrow body: nothing
    assert pixel(mounted, 24) == (10, 200, 10, 255)  # the mount shows beside the rider
    assert pixel(mounted, 4) == (50, 90, 200, 255)  # the rider is drawn over it


def test_class_sprites_need_the_exefs(tmp_path):
    ctx = FakeContext(tmp_path, main=None)
    maps.class_sprites(ctx)
    assert ctx.skipped == ["no ExeFS: map sprite rectangles unavailable, no class sprites or map heads"]
    assert not ctx.out.files


@pytest.mark.parametrize("slot", [maps.GENERIC_HEADS["m"], maps.CHARACTER_HEAD + 3, maps.GREEN_BYLETH[1][1]])
def test_the_head_sheet_holds_each_head_where_the_index_says(tmp_path, monkeypatch, slot):
    slots = sprite_slots()
    texture = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    texture.paste((50, 90, 200, 255), (0, 0, 32, 32))
    texture.paste((250, 250, 0, 255), (40, 40, 60, 60))
    slots[slot] = rects.Rect(64, 64, 0, slot + 1, 40, 40, maps.HEAD_SIZE, maps.HEAD_SIZE)
    ctx = sprite_context(tmp_path, monkeypatch, slots, classdata((0, 0), (0, 0), (100, 0)))
    monkeypatch.setattr(maps.g1t, "texture", lambda data, n: texture)
    maps.class_sprites(ctx)
    index = read_json(ctx, "data/class-sprites.json")
    row = {
        maps.GENERIC_HEADS["m"]: index["heads"]["m"],
        maps.CHARACTER_HEAD + 3: index["heads"]["characters"]["3"],
        maps.GREEN_BYLETH[1][1]: index["looks"]["green"]["heads"]["1"],
    }[slot]
    sheet = Image.open(ctx.out.root / "images/map/map-heads.png")
    yellow = [
        r for r in range(index["heads"]["rows"]) if sheet.getpixel((10, r * maps.HEAD_SIZE + 10)) == (250, 250, 0, 255)
    ]
    assert yellow == [row]
