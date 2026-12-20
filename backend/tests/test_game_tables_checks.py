"""How the imported game tables are checked and filled in (infrastructure/game_tables.py): rows of the wrong shape name
the file they came from, and the names, padding and lookups the tables add. A small made-up import (helpers/fake_import.py)
with one file changed per test; no game data."""

from __future__ import annotations

import json

import pytest

from app.infrastructure import game_tables
from app.infrastructure.game_assets import GameAssetError

WEAPON = {"id": 1, "name": "Iron Sword", "skill": 0, "max_range": 1, "min_range": 1, "uses": 40, "might": 5, "hit": 90,
          "crit": 0, "weight": 5, "flags": 0, "raw": "00"}


def put(assets, relative: str, content) -> None:
    """Write one file of the import, as the importer would, and list it in the manifest."""
    path = assets.root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
    manifest_path = assets.root / "manifest.json"
    manifest = json.loads(manifest_path.read_text("utf-8"))
    manifest["files"][relative] = {}
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")


def text(assets, language: str = "ENG_U") -> dict:
    return json.loads((assets.root / f"text/{language}.json").read_text("utf-8"))


def put_text(assets, category: str, values: dict, language: str = "ENG_U") -> None:
    data = text(assets, language)
    data["categories"][category] = values
    put(assets, f"text/{language}.json", data)


def failure(reader) -> GameAssetError:
    with pytest.raises(GameAssetError) as caught:
        reader()
    return caught.value


# Rows of the wrong shape


@pytest.mark.parametrize(
    "row",
    [
        {**WEAPON, "might": "5"},  # a number field as text
        {**WEAPON, "hit": 90.0},  # a number field as a float
        {**WEAPON, "uses": True},  # a bool is not an int here
        {**WEAPON, "raw": 0},  # raw bytes not written as hex text
    ],
)
def test_a_weapon_row_of_the_wrong_type_names_its_file(fake_import, row):
    put(fake_import, "data/weapons.json", {"weapons": [row]})
    error = failure(game_tables.memory)
    assert error.asset == "data/weapons.json" and "invalid weapons row 1" in str(error)


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ({"not": "a list"}, "invalid weapons rows"),
        ([{**WEAPON, "id": -1}], "invalid weapons rows"),
        ([{**WEAPON, "id": "1"}], "invalid weapons rows"),
        ([{k: v for k, v in WEAPON.items() if k != "crit"}], "invalid weapons rows"),
        ([{**WEAPON, "name": 7}], "invalid weapons rows"),
        (["Iron Sword"], "invalid weapons rows"),
    ],
)
def test_weapon_rows_that_are_not_rows_name_their_file(fake_import, rows, message):
    put(fake_import, "data/weapons.json", {"weapons": rows})
    error = failure(game_tables.memory)
    assert error.asset == "data/weapons.json" and message in str(error)


@pytest.mark.parametrize(
    "change",
    [{"boosts": []}, {"mounted": None}, {"abilities": {}}],
)
def test_class_modifiers_of_the_wrong_shape_name_the_classes_file(fake_import, change):
    row = {"id": 0, "name": "Scout", "boosts": {}, "mounted": {}, "mastery_ability": None, "mastery_art": None,
           "abilities": [], "types": {}, **change}
    put(fake_import, "data/classes.json", {"classes": [row]})
    error = failure(game_tables.memory)
    assert error.asset == "data/classes.json" and "invalid class modifiers or abilities" in str(error)


def test_student_metadata_that_is_not_an_object_names_the_characters_file(fake_import):
    put(fake_import, "data/characters.json", {"characters": [{"id": 0, "name": "Byleth", "student": [1, 2]}]})
    error = failure(game_tables.memory)
    assert error.asset == "data/characters.json" and "invalid student metadata" in str(error)


@pytest.mark.parametrize("maps", [{"maps": {"0": []}}, {"maps": {"x": ["0001"]}}, {"maps": ["0001"]}, {"grids": {}}])
def test_map_grids_of_the_wrong_shape_name_the_maps_file(fake_import, maps):
    put(fake_import, "data/maps.json", maps)
    assert failure(game_tables.maps).asset == "data/maps.json"


def test_a_terrain_table_missing_a_field_names_its_file(fake_import):
    put(fake_import, "data/terrain.json", {"tiles": {"0": {"name": "Plain"}}})
    assert failure(game_tables.terrain).asset == "data/terrain.json"


# What the tables add


def test_names_come_from_the_text_first_then_the_rows(fake_import):
    put(fake_import, "data/weapons.json", {"weapons": [WEAPON, {**WEAPON, "id": 2, "name": "Steel Sword"}]})
    put_text(fake_import, "weapon", {"1": "Épée de fer", "2": ""})
    weapons = game_tables.memory()["weapons"]
    assert weapons["1"]["name"] == "Épée de fer"
    assert weapons["2"]["name"] == "Steel Sword"  # empty text falls back to the row's name
    assert weapons["1"]["might"] == 5 and weapons["1"]["raw"] == "00"


def test_equipment_names_run_to_the_last_one_the_text_knows(fake_import):
    put(fake_import, "data/equipment.json", {"equipment": [{"id": 0, "name": "Shield"}, {"id": 1, "name": "Ring"}]})
    put_text(fake_import, "equipment", {"0": "Shield", "3": "Goddess Ring"})
    assert game_tables.memory()["equipment"] == ["Shield", "Ring", None, "Goddess Ring"]


def test_gambit_names_from_the_text_win_over_the_battalion_rows(fake_import):
    put(fake_import, "data/battalions.json", {"battalions": [
        {"id": 0, "name": "Eagle", "gambit": {"id": 4, "name": "Assault"}},
        {"id": 1, "name": "Lion", "gambit": {"id": 5, "name": "Stride"}},
        {"id": 2, "name": "Deer", "gambit": {"id": "6"}},  # an id that isn't a number is left out
        {"id": 3, "name": "Wyvern", "gambit": "Ruse"},  # so is a gambit that isn't an object
    ]})
    put_text(fake_import, "gambit", {"5": "Stride (text)", "9": ""})
    assert game_tables.memory()["gambits"] == {"4": "Assault", "5": "Stride (text)"}


def test_battalion_levels_are_kept_only_when_all_five_are_there(fake_import):
    levels = [{"phys_atk": n, "note": "x"} for n in range(5)]
    put(fake_import, "data/battalions.json", {"battalions": [
        {"id": 0, "name": "Eagle", "stats_by_level": levels},
        {"id": 2, "name": "Deer", "stats_by_level": levels[:4]},
    ]})
    stats = game_tables.memory()["battalion_stats"]
    assert stats[0] == [{"phys_atk": n} for n in range(5)]  # numbers only
    assert stats[1] is None and stats[2] is None


def test_classes_keep_only_the_boosts_they_have_and_their_tier(fake_import):
    put(fake_import, "data/classes.json", {"classes": [
        {"id": 0, "name": "Scout", "boosts": {"str": 2, "mag": 0}, "mounted": {"mv": 0}, "mastery_ability": 7,
         "mastery_art": None, "abilities": [3, None, 4], "types": {}, "tier": 2, "female_name": "Scoutess"},
        {"id": 1, "name": "Noble", "boosts": {}, "mounted": {}, "mastery_ability": None, "mastery_art": 9,
         "abilities": [], "types": {}, "tier": "1"},
    ]})
    put_text(fake_import, "class", {"0": "Scout"})
    data = game_tables.memory()
    assert data["classes"]["0"] == {"name": "Scout", "boosts": {"str": 2}, "mounted": {}, "female_name": "Scoutess",
                                    "tier": 2}
    assert data["classes"]["1"]["tier"] == 0  # a tier that isn't a number counts as 0
    assert "female_name" not in data["classes"]["1"]
    assert data["class_abilities"] == {"0": [7, 3, 4], "1": [9]}


def test_characters_npcs_and_generic_names(fake_import):
    put(fake_import, "data/characters.json", {"characters": [
        {"id": 2, "name": "Aster", "gender": 1, "student": {"personal_ability": 1, "personal_ability_upgraded": 9}},
        {"id": 40, "name": "Jeralt", "gender": 0},  # an NPC: not a playable character
        {"id": 1041, "name": "Yuri", "gender": 2},  # a Cindered Shadows character with an unknown gender
    ]})
    put(fake_import, "data/abilities.json", {"abilities": [{"id": 0, "name": "Lead", "raw": ""},
                                                          {"id": 1, "name": "Lead by Example", "raw": ""}]})
    put_text(fake_import, "character_full", {"2": "Aster Vale"})
    put_text(fake_import, "npc_and_generic_names", {"40": "Jeralt", "57": "Not an NPC", "150": "Soldier"})
    data = game_tables.memory()
    assert set(data["characters"]) == {"2", "1041"}
    aster = data["characters"]["2"]
    assert aster["full_name"] == "Aster Vale" and aster["gender"] == "Female"
    assert aster["personal"] == "Lead by Example" and aster["personal_plus"] is None  # 9 is past the list
    assert data["characters"]["1041"]["gender"] == ""
    assert data["npc_names"] == {"40": "Jeralt"}
    assert data["generic_names"] == {"150": "Soldier", "1041": "Yuri"}
    assert data["female"] == [2]


def test_scenario_maps_come_from_the_maps_file_and_tolerate_older_imports(fake_import):
    assert game_tables.scenario_maps() == {}  # an import from before the table existed
    put(fake_import, "data/maps.json", {"maps": {"0": ["0001"]}, "scenarios": {"3": 0, "4": "12"}})
    assert game_tables.scenario_maps() == {3: 0, 4: 12}
    put(fake_import, "data/maps.json", {"maps": {"0": ["0001"]}, "scenarios": {"3": "a map"}})
    assert game_tables.scenario_maps() == {}


def test_terrain_rows_follow_the_terrain_kinds_with_the_game_languages_names(fake_import):
    kinds = json.loads((game_tables.DATA / "terrain_kinds.json").read_text(encoding="utf-8"))
    tile = {"name": "Plain", "avo": 0, "def": 0, "res": 0, "heal": 0, "enter": 1, "move_name": "", "wall_hp": 0}
    put(fake_import, "data/terrain.json", {"tiles": {str(i): {**tile, "name": f"Tile {i}"} for i in range(len(kinds))}})
    put_text(fake_import, "terrain", {"0": "Plaine"})
    rows = game_tables.terrain()
    assert len(rows) == len(kinds)
    assert rows[0][:2] == ["Plaine", kinds[0]] and rows[1][0] == "Tile 1"
    assert rows[0][2:] == [0, 0, 0, 0, 1, "", 0]


def test_scenario_names_leave_gaps_for_missing_ids(fake_import):
    put_text(fake_import, "scenario_title", {"0": "First Trial", "3": "Fourth"})
    assert game_tables.scenario_names() == ("First Trial", None, None, "Fourth")


def test_pinned_reads_look_the_import_up_once_and_nest(fake_import, monkeypatch):
    calls = []
    real = game_tables._generation
    monkeypatch.setattr(game_tables, "_generation", lambda: calls.append(1) or real())
    with game_tables.pinned():
        first = game_tables.generation()
        with game_tables.pinned():
            assert game_tables.generation() == first
        game_tables.memory()
        game_tables.maps()
    assert len(calls) == 1
    game_tables.generation()
    assert len(calls) == 2  # outside the block it is looked up again
