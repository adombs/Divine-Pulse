"""Battalion level and modifier rules (domain/battalions.py): the level the game derives from experience, the
modifiers at that level, and what counts as unknown."""

import pytest

from app.domain import battalions as rules

# Made-up modifiers by level: level n adds n to Phys Atk; Hit only from level 3; Cha always 5.
PROGRESSION = [{"phys_atk": n, "hit": 0 if n < 3 else 10, "cha": 5} for n in range(1, 6)]


@pytest.mark.parametrize(("exp", "level", "into"), [
    (0, 1, 0), (99, 1, 99), (100, 2, 0), (115, 2, 15), (299, 3, 99), (300, 4, 0), (399, 4, 99), (400, 5, 0),
])
def test_level_and_experience_into_it(exp, level, into):
    assert rules.level(exp) == level
    assert rules.level_exp(exp) == into


@pytest.mark.parametrize("exp", [None, -1, 401, 0xFFFF])
def test_experience_the_game_cant_hold_is_unknown(exp):
    assert rules.valid_exp(exp) is None
    assert rules.level(exp) is None and rules.level_exp(exp) is None


def test_endurance_and_gambit_uses_have_limits():
    assert [rules.valid_endurance(v) for v in (None, -1, 0, 999, 1000)] == [None, None, 0, 999, None]
    assert [rules.valid_uses(v) for v in (None, -1, 0, 9, 10)] == [None, None, 0, 9, None]


def test_modifiers_are_the_levels_row_without_zeros():
    assert rules.modifiers(PROGRESSION, 0, 30) == {"phys_atk": 1, "cha": 5}
    assert rules.modifiers(PROGRESSION, 215, 30) == {"phys_atk": 3, "hit": 10, "cha": 5}
    assert rules.modifiers(PROGRESSION, 400, 1) == {"phys_atk": 5, "hit": 10, "cha": 5}


def test_spent_endurance_gives_nothing():
    assert rules.modifiers(PROGRESSION, 400, 0) == {}


@pytest.mark.parametrize(("progression", "exp", "endurance"), [
    (None, 100, 30),              # an import from before modifiers were kept
    ([], 100, 30),
    (PROGRESSION[:2], 300, 30),    # a progression shorter than the level
    (PROGRESSION, None, 30),       # experience not read
    (PROGRESSION, 100, None),      # endurance not read
    (PROGRESSION, 100, 5000),      # bytes that aren't a battalion
])
def test_modifiers_are_unknown_without_what_they_need(progression, exp, endurance):
    assert rules.modifiers(progression, exp, endurance) is None


def test_only_known_whole_number_modifiers_count():
    row = {"phys_atk": 2, "hit": "3", "crit": 1.5, "speed": 4, "avo": -1}
    assert rules.modifiers([row], 0, 10) == {"phys_atk": 2, "avo": -1}
