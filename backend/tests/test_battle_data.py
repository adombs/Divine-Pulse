"""Battle reference data the battle log names things with (infrastructure/battle_data.py): scenario, staff, item,
gambit and Rally names, map terrain, and the quests with a battle of their own."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.domain.battle import STEP_ATTACK, STEP_ITEM, STEP_SPELL, HistoryStep, StepUnit
from app.infrastructure import battle_data, game_tables

HEAL, FIRE = 24, 1  # Heal is a support spell (domain.battle.SUPPORT_SPELLS); Fire isn't
TABLES = {
    "spells": {str(HEAL): {"name": "Heal"}, str(FIRE): {"name": "Fire"}},
    "items": {"1": "Vulnerary"},
    "gambits": {"7": "Assembly"},
}


@pytest.fixture
def tables(monkeypatch):
    monkeypatch.setattr(game_tables, "memory", lambda: TABLES)
    monkeypatch.setattr(game_tables, "scenario_names", lambda: (None, "Oil and Water", None))


@pytest.fixture
def no_import(monkeypatch):
    def missing():
        raise OSError("no import")

    monkeypatch.setattr(game_tables, "memory", missing)
    monkeypatch.setattr(game_tables, "scenario_names", missing)


def step(action: int, *, item: int = 0, spell: int | None = None) -> HistoryStep:
    return HistoryStep(turn=1, phase=0, phase_start=False, action=action, item=item, spell=spell)


def test_scenario_names_by_id(tables):
    assert battle_data.scenario_name(1) == "Oil and Water"
    assert battle_data.scenario_name(0) == "" and battle_data.scenario_name(2) == ""
    assert battle_data.scenario_name(3) == "" and battle_data.scenario_name(-1) == ""


def test_scenario_names_without_an_import(no_import):
    assert battle_data.scenario_name(1) == ""


def test_a_staff_with_no_fight_is_named(tables):
    assert battle_data.support_spell(step(STEP_SPELL, spell=HEAL)) == "Heal"


@pytest.mark.parametrize(
    "s",
    [
        step(STEP_SPELL, spell=FIRE),  # an attacking spell
        step(STEP_SPELL, spell=HEAL, item=12),  # a fight in it
        step(STEP_ATTACK, spell=HEAL),  # not magic
        step(STEP_SPELL, spell=None),
    ],
)
def test_other_steps_are_no_staff(tables, s):
    assert battle_data.support_spell(s) is None


def test_items_used_are_named_when_known(tables):
    assert battle_data.item_used(step(STEP_ITEM, item=1)) == "Vulnerary"
    assert battle_data.item_used(step(STEP_ITEM, item=99)) is None
    assert battle_data.item_used(step(STEP_ATTACK, item=1)) is None


def test_staff_and_item_names_without_an_import(no_import):
    assert battle_data.support_spell(step(STEP_SPELL, spell=HEAL)) is None
    assert battle_data.item_used(step(STEP_ITEM, item=1)) is None


def test_gambits_are_named_or_numbered(tables):
    assert battle_data.gambit_name(7) == "Assembly"
    assert battle_data.gambit_name(8) == "Gambit 8"


def test_a_unit_with_one_rally_names_it(monkeypatch):
    monkeypatch.setattr(battle_data, "ability_name", lambda a: {105: "Rally Strength", 106: "Rally Magic"}.get(a))
    one = StepUnit(uid="a:leonie", hp=30, x=1, y=1, abilities=(3, 105))
    two = StepUnit(uid="a:leonie", hp=30, x=1, y=1, abilities=(105, 106))
    none = StepUnit(uid="a:leonie", hp=30, x=1, y=1, abilities=(3,))
    assert battle_data.rally_name(one) == "Rally Strength"
    assert battle_data.rally_name(two) == "Rally"
    assert battle_data.rally_name(none) == "Rally"
    assert battle_data.rally_name(None) == "Rally"


def test_a_rally_with_no_name_is_just_rally(monkeypatch):
    monkeypatch.setattr(battle_data, "ability_name", lambda a: None)
    assert battle_data.rally_name(StepUnit(uid="a:leonie", hp=30, x=1, y=1, abilities=(105,))) == "Rally"


def test_terrain_lists_each_known_tile_once(monkeypatch):
    from app.gamemem import terrain

    plain = SimpleNamespace(
        name="Forest", kind="forest", move="Forest", avo=20, defense=1, res=0, heal=0, enter="all", wall_hp=0
    )
    monkeypatch.setattr(terrain, "terrain", lambda t: plain if t == 1 else None)
    tiles = battle_data.terrain_tiles([[1, 1, 5], [5, 1, 1]])
    assert list(tiles) == [1]
    assert (tiles[1].name, tiles[1].kind, tiles[1].effect, tiles[1].avo) == ("Forest", "forest", "Forest", 20)
    assert battle_data.terrain_tiles([]) == {}


def test_the_bundled_quest_battles_are_read():
    quests = battle_data.quest_battles()
    assert quests and all(isinstance(q, int) for q in quests)
    assert 78 in quests
