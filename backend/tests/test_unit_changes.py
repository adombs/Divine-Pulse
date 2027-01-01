"""Whether a reading changed a unit (domain/changes.py): a reading whose outcome isn't `changed` is never saved."""

from __future__ import annotations

import pytest

from app.domain.changes import Outcome, UnitChange, same_unit
from app.domain.units import Unit

# What a reading from the game (or a scan) can set: a difference in any of these is a change to save.
COMPARED = {
    "full_name",
    "class_name",
    "gender",
    "displayed",
    "bonuses",
    "blue",
    "personal_ability",
    "abilities",
    "accessory",
    "combat_arts",
    "inventory",
    "learned_abilities",
    "learned_arts",
    "battalion",
    "battalion_id",
    "battalion_exp",
    "battalion_endurance",
    "gambit_uses",
    "skills",
    "level",
    "exp",
    "weapon_ranks",
    "mastered_classes",
    "source",
    "game_id",
    "look",
    "birthday",
}
# Left out on purpose: an existing unit keeps its name (domain/handlers.py); the player sets marks, the plan, the
# eBST setup and manual bonuses; deaths and army membership are kept by their own code (domain/membership.py);
# updated_at changes with every reading.
NOT_COMPARED = {
    "name",
    "manual_bonuses",
    "updated_at",
    "ebst_offense",
    "ebst_defense",
    "ebst_stats",
    "ebst_multipliers",
    "death",
    "in_army",
    "plan",
    "marks",
}


def _unit(**update) -> Unit:
    return Unit(name="Hilda", class_name="Fighter", displayed={"hp": 30, "str": 12}, blue=["str", "hp"]).model_copy(
        update=update
    )


def test_every_unit_field_is_compared_or_left_out_on_purpose():
    fields = set(Unit.model_fields)
    assert not COMPARED & NOT_COMPARED
    unsorted = fields - COMPARED - NOT_COMPARED
    assert not unsorted, (
        f"Unit has new fields {sorted(unsorted)}: if a reading from the game sets them, add them to same_unit in "
        "domain/changes.py and to COMPARED here; otherwise to NOT_COMPARED"
    )
    assert not (COMPARED | NOT_COMPARED) - fields, "a field listed here is no longer on Unit"


@pytest.mark.parametrize("field", sorted(COMPARED))
def test_a_difference_in_a_field_from_the_game_is_a_change(field):
    # A value no unit could have, so it differs from whatever the field held.
    assert not same_unit(_unit(), _unit(**{field: [object()] if field == "blue" else object()}))


@pytest.mark.parametrize("field", sorted(NOT_COMPARED))
def test_a_difference_in_a_field_kept_elsewhere_is_not_a_change(field):
    assert same_unit(_unit(), _unit(**{field: object()}))


def test_the_order_of_blue_stats_does_not_matter():
    assert same_unit(_unit(blue=["str", "hp"]), _unit(blue=["hp", "str"]))
    assert not same_unit(_unit(blue=["str", "hp"]), _unit(blue=["str"]))


def test_an_outcome_is_new_and_changed_for_a_unit_not_seen_before():
    outcome = Outcome(subject="Hilda", changes=[UnitChange("hilda", None, _unit())])
    assert outcome.is_new and outcome.changed


def test_an_outcome_with_the_same_unit_is_neither_new_nor_changed():
    outcome = Outcome(
        subject="Hilda", changes=[UnitChange("hilda", _unit(), _unit(updated_at=object(), marks=["star-gold"]))]
    )
    assert not outcome.is_new and not outcome.changed


def test_an_outcome_changes_when_any_one_unit_does():
    same = UnitChange("hilda", _unit(), _unit())
    promoted = UnitChange("hilda", _unit(), _unit(class_name="Warrior"))
    assert Outcome(subject="Hilda", changes=[same, promoted]).changed
    assert not Outcome(subject="Hilda", changes=[same]).changed
    assert not Outcome(subject="Nobody").changed
