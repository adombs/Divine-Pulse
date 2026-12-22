import json

from app.infrastructure.game_assets import GameAssets
from app.infrastructure.game_assets_contents import import_contents

FULL = [
    "data/characters.json", "data/classes.json", "data/weapons.json", "data/items.json", "data/battalions.json",
    "images/portraits/a.png", "images/portraits/b.png", "images/icons/x.png", "data/terrain.json", "images/map/m.png",
    "data/gifts.json", "data/meals.json", "data/music.json", "text/ENG_U.json", "text/JP.json",
]
MUSIC = {"tracks": [{"file": "audio/bgm/1.ogg", "thunder": {"file": "audio/bgm/2.ogg"}}, {"file": "audio/bgm/3.ogg"}]}


def by_id(parts):
    return {part["id"]: part for part in parts}


def test_a_full_import_has_every_part_with_counts():
    parts = by_id(import_contents(FULL, MUSIC))
    assert all(part["present"] for part in parts.values())
    assert parts["portraits"]["detail"] == "2 images"
    assert parts["music"]["detail"] == "2 themes"
    assert parts["thunder"]["detail"] == "1 theme"
    assert parts["languages"]["detail"].startswith("2 of ")
    assert parts["characters"]["detail"] is None


def test_an_old_import_lacks_thunder_meals_and_map_art():
    old = [rel for rel in FULL if rel not in {"data/meals.json", "images/map/m.png"}]
    parts = by_id(import_contents(old, {"tracks": [{"file": "audio/bgm/1.ogg"}]}))
    assert not parts["thunder"]["present"] and parts["thunder"]["detail"] is None
    assert not parts["gifts"]["present"]
    assert not parts["map"]["present"]
    assert parts["music"]["present"] and parts["characters"]["present"]


def test_a_partial_import_without_music_or_text():
    parts = by_id(import_contents(["data/characters.json", "data/classes.json"], None))
    assert parts["characters"]["present"]
    assert [p for p, part in parts.items() if not part["present"]] == [
        "items", "portraits", "icons", "map", "gifts", "music", "thunder", "languages"]


def test_bad_music_tables_count_as_no_music():
    for music in ({"tracks": "x"}, {"tracks": [1, None]}, {}, []):
        parts = by_id(import_contents(FULL, music))
        assert not parts["music"]["present"] and not parts["thunder"]["present"]


def write_import(root, files, music=None):
    root.mkdir(parents=True)
    for rel in files:
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(music if rel == "data/music.json" else {}), encoding="utf-8")
    manifest = {"format": 1, "files": {rel: {} for rel in files}, "dump": {"version": "1.2.0"}}
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_status_lists_the_contents_and_reads_thunder_from_the_music_table(tmp_path):
    write_import(tmp_path / "assets", FULL, MUSIC)
    status = GameAssets(tmp_path / "assets").status()
    assert status["outdated"]
    assert by_id(status["contents"])["thunder"]["present"]


def test_status_survives_an_unreadable_music_table(tmp_path):
    write_import(tmp_path / "assets", FULL, MUSIC)
    (tmp_path / "assets" / "data" / "music.json").write_text("not json", encoding="utf-8")
    contents = by_id(GameAssets(tmp_path / "assets").status()["contents"])
    assert not contents["music"]["present"] and contents["characters"]["present"]
