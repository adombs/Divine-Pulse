"""Level-ups and stat gains in a battle's log (application/battle_growth.py), on synthetic units: logged as they show,
named with their level once it goes up, taken back by a Divine Pulse, and moved after the action that earned them."""

from datetime import datetime, timezone

from app.application.battle_growth import grow, order_growth, undo_growth
from app.domain.battle import ArmySample, Battle, BattleEvent, BattleUnitStats, LogEntry

BASE = {"hp": 30, "mv": 5, "str": 12, "mag": 6, "dex": 10, "spd": 11, "lck": 8, "def": 9, "res": 5, "cha": 7}


def battle() -> Battle:
    return Battle(id="b1", run_id="r1", started_at=datetime(2026, 12, 21, tzinfo=timezone.utc))


def unit(level: int = 10, class_name: str = "Myrmidon", **values: int) -> BattleUnitStats:
    now = {**BASE, **values}
    return BattleUnitStats(
        key="u1", name="Byleth", class_name=class_name, start_level=level, level=level, start=dict(now), now=dict(now)
    )


def sample(level: int = 10, class_name: str = "Myrmidon", **values: int) -> ArmySample:
    return ArmySample(key="u1", name="Byleth", class_name=class_name, level=level, values={**BASE, **values})


def growth(b: Battle) -> list[tuple[str, int | None, dict[str, int], str]]:
    return [(e.kind, e.level, e.gains, e.text) for e in b.events]


def test_a_level_up_is_logged_with_its_gains_and_taken_as_the_new_values():
    b, u = battle(), unit()
    assert grow(b, u, sample(11, hp=31, str=13), t=5.0, history=True) is False
    assert growth(b) == [("level_up", 11, {"hp": 1, "str": 1}, "Byleth reached level 11 (HP +1, Str +1)")]
    assert (u.level, u.now["hp"], u.now["str"]) == (11, 31, 13)


def test_a_level_up_without_gains_says_so():
    b, u = battle(), unit()
    grow(b, u, sample(11), t=5.0, history=True)
    assert growth(b)[0][3] == "Byleth reached level 11 (no stat gains)"


def test_plus_ones_before_the_level_shows_are_a_level_up_then_named_when_the_level_goes_up():
    b, u = battle(), unit()
    grow(b, u, sample(10, hp=31, spd=12), t=5.0, history=True)
    assert growth(b) == [("level_up", None, {"hp": 1, "spd": 1}, "Byleth leveled up (HP +1, Spd +1)")]
    assert u.assumed_level_ups == 1
    # The level catches up with one more gain read with it: one line, named, with every gain.
    grow(b, u, sample(11, hp=31, spd=12, **{"def": 10}), t=5.2, history=True)
    assert growth(b) == [
        ("level_up", 11, {"hp": 1, "spd": 1, "def": 1}, "Byleth reached level 11 (HP +1, Spd +1, Def +1)")
    ]
    assert u.assumed_level_ups == 0


def test_two_levels_at_once_name_the_guessed_one_and_log_the_other():
    b, u = battle(), unit()
    grow(b, u, sample(10, str=13), t=5.0, history=True)
    grow(b, u, sample(12, str=14, mag=7), t=6.0, history=True)
    assert [(kind, level) for kind, level, _, _ in growth(b)] == [("level_up", 11), ("level_up", 12)]
    # Which level gave which gain can't be told apart: they all go on the line already shown.
    assert growth(b)[0][2] == {"str": 2, "mag": 1}
    assert growth(b)[1][3] == "Byleth reached level 12 (no stat gains)"


def test_a_stat_booster_is_a_stat_gain_not_a_level_up():
    b, u = battle(), unit()
    grow(b, u, sample(10, str=14), t=5.0, history=True)
    assert growth(b) == [("stat_up", None, {"str": 2}, "Byleth: Str +2")]
    assert u.assumed_level_ups == 0


def test_a_move_gain_alone_is_not_a_level_up():
    b, u = battle(), unit()
    grow(b, u, sample(10, mv=6), t=5.0, history=True)
    assert growth(b)[0][0] == "stat_up"


def test_another_class_at_the_same_level_moves_the_start_values_instead_of_logging_growth():
    b, u = battle(), unit(class_name="Paladin", mv=7, **{"def": 11})
    assert grow(b, u, sample(10, class_name="Paladin (dismounted)", mv=4, **{"def": 9}), t=5.0, history=True) is False
    assert b.events == []
    assert (u.start["mv"], u.start["def"]) == (4, 9)
    assert u.class_name == "Paladin (dismounted)"


def test_values_going_down_are_undone_and_without_history_taken_off_the_log():
    b, u = battle(), unit()
    grow(b, u, sample(10, str=14), t=4.0, history=False)
    grow(b, u, sample(11, hp=31, str=14), t=5.0, history=False)
    assert len(b.events) == 2
    # A Divine Pulse to before the level-up: that line goes, the booster stays.
    assert grow(b, u, sample(10, str=14), t=6.0, history=False) is True
    assert growth(b) == [("stat_up", None, {"str": 2}, "Byleth: Str +2")]
    assert u.level == 10


def test_with_the_games_history_an_undo_leaves_the_log_for_the_tracker_to_branch():
    b, u = battle(), unit()
    grow(b, u, sample(11, hp=31), t=5.0, history=True)
    assert grow(b, u, sample(10), t=6.0, history=True) is True
    assert len(b.events) == 1
    assert u.assumed_level_ups == 0


def test_undo_growth_stops_once_the_values_are_back_and_keeps_other_units_lines():
    b, u = battle(), unit(11, hp=32, str=14)
    b.events = [
        BattleEvent(t=1.0, kind="level_up", unit="u1", gains={"hp": 1}, level=10, text="old"),
        BattleEvent(t=2.0, kind="level_up", unit="u2", gains={"str": 1}, level=5, text="someone else"),
        BattleEvent(t=3.0, kind="level_up", unit="u1", gains={"hp": 1, "str": 1}, level=11, text="undone"),
    ]
    undo_growth(b, u, sample(10, hp=31, str=13))
    assert [e.text for e in b.events] == ["old", "someone else"]


def log(t: float, kind: str = "attack", actor: str | None = "a:u1", target: str | None = "e:1") -> LogEntry:
    return LogEntry(t=t, kind=kind, text=kind, actor_id=actor, target_id=target)


def test_order_growth_moves_a_level_up_to_the_action_that_earned_it():
    b = battle()
    b.events = [BattleEvent(t=10.0, kind="level_up", unit="u1", gains={"hp": 1}, level=11, text="up")]
    b.log = [log(9.0), log(10.6)]
    assert order_growth(b) is True
    assert b.events[0].t == 10.6


def test_order_growth_leaves_it_when_already_in_order_or_another_unit_or_a_new_phase_comes_first():
    in_order = battle()
    in_order.events = [BattleEvent(t=10.0, kind="level_up", unit="u1", text="up")]
    in_order.log = [log(10.0), log(11.0)]
    assert order_growth(in_order) is False

    other = battle()
    other.events = [BattleEvent(t=10.0, kind="level_up", unit="u1", text="up")]
    other.log = [log(10.5, actor="a:u2")]
    assert order_growth(other) is False

    phase = battle()
    phase.events = [BattleEvent(t=10.0, kind="level_up", unit="u1", text="up")]
    phase.log = [log(10.5, kind="phase", actor=None, target=None), log(10.5)]
    assert order_growth(phase) is False
    assert phase.events[0].t == 10.0


def test_order_growth_skips_pulses_and_keeps_events_sorted():
    b = battle()
    b.events = [
        BattleEvent(t=10.0, kind="level_up", unit="u1", text="up"),
        BattleEvent(t=10.4, kind="stat_up", unit="u2", text="other"),
    ]
    b.log = [log(10.2, kind="pulse", actor=None, target=None), log(10.6, target="a:u1", actor="e:1")]
    assert order_growth(b) is True
    assert [e.text for e in b.events] == ["other", "up"]
