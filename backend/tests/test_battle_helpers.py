"""The small helpers in domain/battle.py that the tracker's parts share: uses spent and the log's stat texts."""

from app.domain.battle import (
    CONSUMABLES,
    WEAPONS,
    gain_text,
    looks_like_level_up,
    plus_text,
    uses_by_item,
    uses_spent,
)


def test_uses_by_item_adds_up_copies_and_keeps_only_the_ids_asked_for():
    items = ((10, 20), (10, 5), (1000, 3), (2000, 1))
    assert uses_by_item(items, WEAPONS) == {10: 25}
    assert uses_by_item(items, CONSUMABLES) == {1000: 3}


def test_uses_spent_counts_uses_and_used_up_items_but_not_trades_or_returns():
    assert uses_spent({10: 20}, {10: 18}) == 2
    assert uses_spent({1000: 1}, {}) == 1  # its last use: used up
    assert uses_spent({10: 20}, {}) == 0  # traded or sent to the convoy
    assert uses_spent({10: 18}, {10: 20}) == -2  # time turned back


def test_stat_texts():
    assert gain_text({"str": 2, "def": -1}) == "Str +2, Def -1"
    assert plus_text({"hp": 1, "spd": 1, "res": 0}) == "HP +1, Spd +1"
    assert plus_text({}) == "no stat gains"


def test_a_level_up_is_one_point_in_some_stats_and_nothing_else():
    assert looks_like_level_up({"hp": 1, "str": 1})
    assert not looks_like_level_up({"str": 2})  # a stat booster
    assert not looks_like_level_up({"mv": 1})
    assert not looks_like_level_up({})
