"""The data family's whole tables on synthetic rows: characters with their student sections, weapons, spells, combat
arts, abilities, factions, and one extract run writing every file (no game data in the repo)."""

from __future__ import annotations

import json
import struct
from types import SimpleNamespace

from app.gamefiles.extract import data
from app.gamefiles.output import Output

from test_gamefiles_data import section_file, text_with

PERSON = 80  # bytes in a persondata s0 row the reader looks at (caps end at 0x4E)


def person_row(name_id: int = 0, allegiance: int = 0) -> bytes:
    row = bytearray(PERSON)
    struct.pack_into("<H", row, 0x12, name_id)
    row[0x24] = allegiance
    row[0x2C], row[0x2D] = 0xFF, 0xFF  # no crests
    return bytes(row)


def student_rows(count: int) -> dict[str, list[bytes]]:
    """Per-student sections where every student starts at E in swords and knows nothing else."""
    ranks = bytearray([0xFF] * 34)
    ranks[9] = 0
    return {
        "ranks": [bytes(ranks)] * count,
        "spells": [bytes([0] * 5 + [0] * 5 + [0xFF] * 10)] * count,
        "abilities": [bytes([0xFF] * 62)] * count,
        "arts": [bytes([0xFF] * 30)] * count,
    }


def budding(who: int, skill: int, art: int = 0xFF, ability: int = 0xFF) -> bytes:
    return struct.pack("<H", who) + bytes([0, skill, art, ability])


# Characters


def test_characters_students_dlc_students_and_others():
    persons = [person_row(name_id=n) for n in range(data.DLC_FIRST + 1)]
    rows = {"persons": persons, **student_rows(data.STUDENT_IDS + 1), "budding": []}
    text = text_with(i1157="Byleth", i1731="", i2305="Eisner", i1193="Jeritza", i1197="Hapi")
    result = data.characters(rows, text)
    people = result["characters"]
    assert len(people) == data.DLC_FIRST + 1 and [p["id"] for p in people[:3]] == [0, 1, 2]
    assert people[0]["name"] == "Byleth" and people[0]["full_name"] == "Byleth Eisner"  # an empty middle name is left out
    assert people[0]["student"]["skills"]["sword"]["start_rank"] == "E"
    assert "full_name" not in people[36] and people[36]["name"] == "Jeritza"  # a student, but past the named houses
    assert "student" in people[36]
    assert "student" not in people[100] and "full_name" not in people[100]  # not a student at all
    dlc = people[data.DLC_FIRST]
    assert dlc["student"]["skills"]["sword"]["start_rank"] == "E" and "full_name" not in dlc
    assert result["budding_talents"] == []


def test_characters_without_a_section_row_are_not_students():
    """A DLC id whose per-student row the table doesn't have stays a plain character."""
    persons = [person_row() for _ in range(data.DLC_FIRST + 1)]
    rows = {"persons": persons, **student_rows(data.STUDENT_IDS), "budding": []}
    people = data.characters(rows, text_with())["characters"]
    assert "student" in people[data.STUDENT_IDS - 1]
    assert "student" not in people[data.DLC_FIRST]


def test_characters_list_only_the_first_persons():
    persons = [person_row() for _ in range(data.PERSONS + 5)]
    rows = {"persons": persons, **student_rows(1), "budding": []}
    assert len(data.characters(rows, text_with())["characters"]) == data.PERSONS


def test_budding_talents_drop_padding_and_sort_by_character():
    rows = {
        "persons": [person_row()],
        **student_rows(1),
        "budding": [
            budding(7, 3, art=12),
            budding(2999, 0),  # padding rows use id 2999
            budding(2, 6, ability=40),
            budding(2, 0),
            budding(9, 200),  # a skill byte past the list
        ],
    }
    talents = data.characters(rows, text_with())["budding_talents"]
    assert talents == [
        {"character": 2, "skill": "faith", "combat_art": None, "ability": 40},
        {"character": 2, "skill": "sword", "combat_art": None, "ability": None},
        {"character": 7, "skill": "bow", "combat_art": 12, "ability": None},
        {"character": 9, "skill": None, "combat_art": None, "ability": None},
    ]


def test_factions_name_every_faction_and_each_character_s_allegiance():
    result = data.factions([person_row(allegiance=4), person_row(allegiance=1)], text_with(i9498="Empire", i9520="Last"))
    assert len(result["factions"]) == data.FACTIONS
    assert result["factions"][0] == {"id": 0, "name": "Empire"}
    assert result["factions"][22] == {"id": 22, "name": "Last"}
    assert result["characters"] == [{"id": 0, "allegiance": 4}, {"id": 1, "allegiance": 1}]


# Classes


def class_tables(count: int) -> dict[str, list[bytes]]:
    return {
        "classes": [bytes(118)] * count,
        "certification": [bytes([0, 0xFF, 1, 2] + [0] * 11)] * count,
        "tiers": [b"\x00"],
        "abilities": [bytes([0xFF] * 5)] * count,
    }


def test_war_monk_has_a_female_name():
    records = data.classes(class_tables(86), text_with(i3538="War Monk", i3553="War Cleric"))
    assert records[85]["name"] == "War Monk" and records[85]["female_name"] == "War Cleric"
    assert all("female_name" not in r for n, r in enumerate(records) if n != 85)
    assert records[0]["certification"]["seal_item"] is None and records[0]["level"] == 0


def test_a_class_tier_past_the_table_has_no_level():
    tables = class_tables(1)
    row = bytearray(118)
    row[0x45] = 4
    tables["classes"] = [bytes(row)]
    [record] = data.classes(tables, text_with())
    assert record["tier"] == 4 and record["level"] is None


# Weapons, spells, combat arts, abilities


def weapon_row(**at: int) -> bytes:
    row = bytearray(24)
    for key, value in at.items():
        row[int(key.removeprefix("b"), 16)] = value
    return bytes(row)


def test_weapons_start_at_id_ten_and_skip_unused_slots():
    rows = [weapon_row(b00=1, b06=2, b07=2, b0A=1, b0B=40, b10=5, b11=90, b13=5, b16=3), weapon_row(), weapon_row()]
    text = text_with(i3756="Iron Sword", i4256="A plain sword.", i3757="TBD")
    [sword] = data.weapons(rows, text)
    assert sword["id"] == 10 and sword["name"] == "Iron Sword" and sword["description"] == "A plain sword."
    assert (sword["weapon_type"], sword["rank"], sword["min_range"], sword["max_range"]) == (1, 2, 1, 2)
    assert (sword["uses"], sword["might"], sword["hit"], sword["crit"], sword["weight"]) == (40, 5, 90, 0, 5)
    assert sword["flags"] == 3 and sword["raw"] == rows[0].hex()


def test_spells_turn_range_codes_into_formulas():
    rows = [weapon_row(b07=100), weapon_row(b07=2), weapon_row(b07=130), weapon_row(b07=111), weapon_row()]
    text = text_with(i7836="Thoron", i8136="Long range.", i7837="Fire", i7838="Meteor", i7839="Bolting", i7840="TBD")
    spells = data.spells(rows, text)
    assert [s["name"] for s in spells] == ["Thoron", "Fire", "Meteor", "Bolting"]
    assert [s["range_formula"] for s in spells] == ["mag/2", None, "all", "mag/4"]
    assert spells[0]["description"] == "Long range." and spells[1]["max_range"] == 2


def test_combat_arts_have_a_signed_durability_cost():
    rows = [weapon_row(b03=3, b04=10, b05=20, b0A=0xFD), weapon_row(b0A=5), weapon_row()]
    text = text_with(i6014="Smash", i6314="A heavy blow.", i6015="Heal art")
    arts = data.combat_arts(rows, text)
    assert arts[0] == {"id": 0, "name": "Smash", "description": "A heavy blow.", "might": 3, "crit": 10,
                       "hit": 20, "cost": -3, "raw": rows[0].hex()}
    assert arts[1]["cost"] == 5 and len(arts) == 2


def test_abilities_have_signed_amounts_and_stats():
    row = bytes([5, 0xFB, 0, 2] + [0] * 6 + [4, 7, 0] + [0] * 3)
    text = text_with(i7236="Sword Prowess", i7536="Hit +5.", i7237="TBD")
    [ability] = data.abilities([row, row], text)
    assert ability == {"id": 0, "name": "Sword Prowess", "description": "Hit +5.", "amounts": [5, -5, 0],
                       "weapon_type": 2, "stats": [4, 7, 0], "raw": row.hex()}


# The whole extract


def run(tmp_path, monkeypatch, files: dict[str, bytes], strings: list[str] | None = None):
    monkeypatch.setattr(data, "load", lambda ctx, name: files.get(name))
    texts = [[], [], strings if strings is not None else [""] * 11000]
    skipped: list[str] = []
    out = Output(tmp_path)
    ctx = SimpleNamespace(text=lambda: texts, out=out, skip=skipped.append)
    data.extract(ctx)
    read = lambda name: json.loads((tmp_path / "data" / f"{name}.json").read_text(encoding="utf-8"))  # noqa: E731
    return out, skipped, read


def test_extract_writes_every_table_with_its_source(tmp_path, monkeypatch):
    persons = [person_row(name_id=0, allegiance=3), person_row(name_id=1)]
    persons[0] = persons[0][:0x2C] + bytes([5, 0xFF]) + persons[0][0x2E:]  # a crest
    pair = bytearray(12)
    struct.pack_into("<HH", pair, 2, 0, 1)
    pair[9] = 0x04
    sections = [(PERSON, persons)] + [(1, [])] * 11
    students = student_rows(2)
    sections[3], sections[4] = (34, students["ranks"]), (20, students["spells"])
    sections[5], sections[7] = (62, students["abilities"]), (30, students["arts"])
    sections[10], sections[11] = (12, [bytes(pair)]), (6, [budding(1, 1)])
    fixed = [(1, [])] * 12
    fixed[0], fixed[1], fixed[7] = (24, [weapon_row(b10=5)]), (24, [weapon_row(b07=100)]), (24, [weapon_row()])
    fixed[5], fixed[6] = (24, [weapon_row(b10=2)]), (24, [weapon_row(b0B=3)])
    gift = bytes([1, 0xFF, 0xFF, 0xFF, 2, 0xFF, 0xFF] + [0xFF] * 10)
    files = {
        "fixed_persondata.bin": section_file(*sections),
        "fixed_classdata.bin": section_file((118, [bytes(118)]), (15, [bytes([0, 0xFF, 1, 2] + [0] * 11)]),
                                            (1, [b"\x00"]), (5, [bytes([0xFF] * 5)])),
        "fixed_data.bin": section_file(*fixed),
        "fixed_skill.bin": section_file((16, [bytes(16)])),
        "fixed_growthdata.bin": section_file((1, []), (1, []), (2, [struct.pack("<H", 40)])),
        "fixed_presentdata.bin": section_file((1, []), (17, [bytes(17), bytes(17), gift])),
    }
    strings = [""] * 11000
    for index, value in {1157: "Byleth", 1158: "Edelgard", 3453: "Noble", 3756: "Iron Sword", 7836: "Thoron",
                         4556: "Ring", 4656: "Vulnerary", 6014: "Smash", 7236: "Prowess", 9498: "Empire",
                         9590 + 5: "Crest of Seiros", 10142 + 2: "Book"}.items():
        strings[index] = value
    out, skipped, read = run(tmp_path, monkeypatch, files, strings)
    assert skipped == ["data: fixed_lobby_activity.bin not found; the tables that need it are not written"]
    characters = read("characters")
    assert [c["name"] for c in characters["characters"]] == ["Byleth", "Edelgard"]
    assert characters["budding_talents"] == [{"character": 1, "skill": "lance", "combat_art": None, "ability": None}]
    assert read("factions")["characters"] == [{"id": 0, "allegiance": 3}, {"id": 1, "allegiance": 0}]
    assert read("crests-by-person")["characters"] == [{"id": 0, "crests": [5]}]
    assert read("supports")["pairs"] == [{"a": 0, "b": 1, "a_name": "Byleth", "b_name": "Edelgard", "ranks": ["A"], "row": 0}]
    assert read("classes")["classes"][0]["name"] == "Noble"
    assert read("weapons")["weapons"][0]["might"] == 5
    assert read("spells")["spells"][0]["range_formula"] == "mag/2"
    assert read("equipment")["equipment"][0]["effects"]["prot"] == 2
    assert read("items")["items"][0]["uses"] == 3
    assert read("combat-arts")["combat_arts"][0]["name"] == "Smash"
    assert read("battalions")["battalions"] == []
    assert read("abilities")["abilities"][0]["name"] == "Prowess"
    assert read("ranks")["ranks"] == [{"rank": "E", "exp": 40}]
    assert read("gifts")["characters"][0]["liked"][0] == {"id": 1, "name": ""}
    assert read("gifts")["characters"][0]["disliked"] == [{"id": 2, "name": "Book"}]
    sources = {name: entry["source"] for name, entry in out.files.items()}
    assert sources == {
        "data/characters.json": "fixed_persondata.bin sections 0, 3-5, 7, 11",
        "data/factions.json": "fixed_persondata.bin section 0 +0x24",
        "data/crests-by-person.json": "fixed_persondata.bin section 0 +0x2C/+0x2D",
        "data/supports.json": "fixed_persondata.bin section 10",
        "data/classes.json": "fixed_classdata.bin sections 0-3",
        "data/weapons.json": "fixed_data.bin section 0",
        "data/spells.json": "fixed_data.bin section 1",
        "data/equipment.json": "fixed_data.bin section 5",
        "data/items.json": "fixed_data.bin section 6",
        "data/combat-arts.json": "fixed_data.bin section 7",
        "data/battalions.json": "fixed_data.bin sections 3, 8, 11",
        "data/abilities.json": "fixed_skill.bin section 0",
        "data/ranks.json": "fixed_growthdata.bin section 2",
        "data/gifts.json": "fixed_presentdata.bin section 1",
    }


def test_extract_without_any_table_writes_nothing_and_says_which_are_missing(tmp_path, monkeypatch):
    out, skipped, _ = run(tmp_path, monkeypatch, {})
    assert out.files == {}
    assert skipped == [f"data: {name} not found; the tables that need it are not written" for name in data.DATA_ENTRIES]


def test_extract_without_the_string_table_writes_nothing(tmp_path, monkeypatch):
    loaded: list[str] = []
    monkeypatch.setattr(data, "load", lambda ctx, name: loaded.append(name))
    skipped: list[str] = []
    out = Output(tmp_path)
    data.extract(SimpleNamespace(text=lambda: [[], []], out=out, skip=skipped.append))
    assert skipped == ["data: the text file has no string table 2; nothing written"]
    assert out.files == {} and loaded == []  # no table is even read
