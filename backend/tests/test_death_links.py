"""Fallen units' links to the battle where they fell, kept in step when battles are set aside or brought back
(application/death_links.py)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.application.death_links import relink_deaths, relinked
from app.domain.battle import Battle, BattleUnitStats, LogEntry
from app.domain.units import Death, Unit

START = datetime(2026, 11, 1, tzinfo=timezone.utc)
DIED_AT = datetime(2026, 11, 2, 12, tzinfo=timezone.utc)


def battle(
    id: str, keys: list[str], log: list[LogEntry], *, day: int = 0, name: str = "Battle in the Forest"
) -> Battle:
    started = START + timedelta(days=day)
    return Battle(
        id=id,
        run_id="run",
        started_at=started,
        ended_at=started + timedelta(hours=1),
        units=[BattleUnitStats(key=k, name=k.title(), start_level=1, level=1, start={}, now={}) for k in keys],
        map_name=name,
        scenario=82,
        log=log,
    )


def fell(key: str, step: int) -> LogEntry:
    return LogEntry(t=step * 10.0, turn=2, kind="fell", text=f"{key} fell.", unit=key, actor_id=f"a:{key}", step=step)


def dead(battle_id: str | None, *, step: int | None = 4, manual: bool = False) -> Unit:
    death = Death(
        battle_id=battle_id,
        battle_name="Old map" if battle_id else "",
        scenario=82 if battle_id else None,
        turn=2 if battle_id else None,
        step=step if battle_id else None,
        t=step * 10.0 if battle_id and step else None,
        manual=manual,
        at=DIED_AT,
    )
    return Unit(name="Raphael", game_id=20, death=death)


ALIVE = Unit(name="Byleth", game_id=0)


def test_a_death_linked_to_a_discarded_battle_moves_to_where_the_unit_still_fell():
    history = [battle("b2", ["byleth", "raphael"], [fell("raphael", 7)], day=1, name="The Eagle and Lion")]
    changed = relinked({"byleth": ALIVE, "raphael": dead("b1")}, history)
    assert list(changed) == ["raphael"]
    death = changed["raphael"].death
    assert death is not None
    assert (death.battle_id, death.battle_name, death.step, death.turn, death.t) == (
        "b2",
        "The Eagle and Lion",
        7,
        2,
        70.0,
    )


def test_with_no_fall_left_the_link_is_cleared_but_the_unit_stays_dead():
    changed = relinked({"raphael": dead("b1")}, [battle("b2", ["byleth"], [])])
    death = changed["raphael"].death
    assert death is not None
    assert (death.battle_id, death.battle_name, death.scenario, death.turn, death.step, death.t, death.by) == (
        None,
        "",
        None,
        None,
        None,
        None,
        None,
    )


def test_a_link_to_a_battle_still_in_the_history_is_kept_without_a_recorded_fall():
    assert relinked({"raphael": dead("b1")}, [battle("b1", ["raphael"], [])]) == {}


def test_a_dead_unit_with_no_link_and_no_fall_is_left_alone():
    assert relinked({"raphael": dead(None)}, [battle("b1", ["byleth"], [])]) == {}


def test_a_restored_battle_gives_an_unlinked_death_its_fall():
    changed = relinked({"raphael": dead(None)}, [battle("b1", ["raphael"], [fell("raphael", 3)])])
    death = changed["raphael"].death
    assert death is not None and (death.battle_id, death.step) == ("b1", 3)


def test_marked_by_hand_and_the_time_of_death_are_kept():
    changed = relinked({"raphael": dead("b1", manual=True)}, [])
    death = changed["raphael"].death
    assert death is not None and death.manual and death.at == DIED_AT


def test_a_link_already_right_is_not_reported():
    history = [battle("b1", ["raphael"], [fell("raphael", 4)])]
    first = relinked({"raphael": dead("gone")}, history)
    assert relinked(first, history) == {}


def test_living_units_are_never_touched():
    history = [battle("b1", ["byleth"], [fell("byleth", 2)])]
    assert relinked({"byleth": ALIVE}, history) == {}


class Runs:
    def __init__(self, units: dict[str, Unit]):
        self.units = units
        self.applied: list[tuple[str, dict]] = []

    def get(self, run_id: str):
        class _Run:
            units = self.units

        return _Run()

    def apply_units(self, run_id: str, units) -> None:
        self.applied.append((run_id, dict(units)))


class Events:
    def __init__(self):
        self.items: list[tuple[str, dict]] = []

    def publish(self, kind: str, payload: dict) -> None:
        self.items.append((kind, payload))


def test_relink_deaths_saves_only_the_changed_units_and_announces_them_once():
    runs, events = Runs({"byleth": ALIVE, "raphael": dead("b1")}), Events()
    keys = relink_deaths(runs, "run", [], events)
    assert keys == ["raphael"]
    assert [(rid, list(units)) for rid, units in runs.applied] == [("run", ["raphael"])]
    assert events.items == [("units_changed", {"run_id": "run"})]


def test_relink_deaths_does_nothing_when_nothing_changed():
    runs, events = Runs({"byleth": ALIVE}), Events()
    assert relink_deaths(runs, "run", [], events) == []
    assert runs.applied == [] and events.items == []
