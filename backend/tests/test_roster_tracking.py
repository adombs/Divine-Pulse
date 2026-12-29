"""Saving a roster read: every change in one write, nothing for unchanged units (application/roster_tracking.py)."""

from __future__ import annotations

import pytest

from app.application.roster_tracking import RosterUpdates
from app.domain.changes import Outcome, UnitChange
from app.domain.readings import UnitStatsReading
from app.domain.runs import Run
from app.domain.units import Unit

OLD = {"lysithea": Unit(name="Lysithea", class_name="Noble"), "raphael": Unit(name="Raphael", class_name="Commoner")}


def reading(key: str, game_id: int | None) -> UnitStatsReading:
    return UnitStatsReading(screen="memory", name_candidates=[key], values={}, game_id=game_id)


class Store:
    def __init__(self, fail: bool = False):
        self.saves: list[tuple[str, dict]] = []
        self.fail = fail

    def apply_units(self, run_id, units) -> None:
        if self.fail:
            raise OSError("disk full")
        self.saves.append((run_id, dict(units)))


def proposing(outcomes: dict[str, Outcome]):
    return lambda r, run: outcomes[r.name_candidates[0]]


def promoted(key: str, cls: str, *warnings: str) -> Outcome:
    before = OLD[key]
    return Outcome(
        key.title(), [UnitChange(key, before, before.model_copy(update={"class_name": cls}))], list(warnings)
    )


def unchanged(key: str, *warnings: str) -> Outcome:
    return Outcome(key.title(), [UnitChange(key, OLD[key], OLD[key].model_copy())], list(warnings))


def run() -> Run:
    return Run(id="run", name="Run", units=dict(OLD))


def test_every_change_is_saved_in_one_write():
    store, r = Store(), run()
    updates = RosterUpdates(
        store, proposing({"lysithea": promoted("lysithea", "Mage"), "raphael": promoted("raphael", "Fighter")})
    )
    result = updates.apply(r, [reading("lysithea", 13), reading("raphael", 20)])
    assert [c.key for c in result.changes] == ["lysithea", "raphael"]
    assert len(store.saves) == 1
    run_id, saved = store.saves[0]
    assert run_id == "run" and {k: u.class_name for k, u in saved.items()} == {"lysithea": "Mage", "raphael": "Fighter"}
    assert r.units["lysithea"].class_name == "Mage" and r.units["raphael"].class_name == "Fighter"


def test_an_unchanged_unit_saves_nothing_but_still_maps_its_game_id():
    store = Store()
    result = RosterUpdates(store, proposing({"lysithea": unchanged("lysithea", "ignored")})).apply(
        run(), [reading("lysithea", 13)]
    )
    assert store.saves == [] and result.changes == [] and result.warnings == []
    assert result.keys == {13: "lysithea"}


def test_only_changed_units_are_saved_when_some_change():
    store = Store()
    updates = RosterUpdates(
        store, proposing({"lysithea": unchanged("lysithea"), "raphael": promoted("raphael", "Fighter")})
    )
    result = updates.apply(run(), [reading("lysithea", 13), reading("raphael", 20)])
    assert list(store.saves[0][1]) == ["raphael"]
    assert result.keys == {13: "lysithea", 20: "raphael"}


def test_a_reading_without_a_game_id_maps_no_key():
    result = RosterUpdates(Store(), proposing({"raphael": promoted("raphael", "Fighter")})).apply(
        run(), [reading("raphael", None)]
    )
    assert result.keys == {} and [c.key for c in result.changes] == ["raphael"]


def test_warnings_name_their_unit():
    updates = RosterUpdates(Store(), proposing({"raphael": promoted("raphael", "Fighter", "two names match")}))
    assert updates.apply(run(), [reading("raphael", 20)]).warnings == ["Raphael: two names match"]


def test_a_new_unit_is_a_change():
    store, r = Store(), run()
    joined = Unit(name="Ignatz")
    updates = RosterUpdates(store, proposing({"ignatz": Outcome("Ignatz", [UnitChange("ignatz", None, joined)])}))
    result = updates.apply(r, [reading("ignatz", 25)])
    assert [c.key for c in result.changes] == ["ignatz"] and r.units["ignatz"] == joined
    assert list(store.saves[0][1]) == ["ignatz"]


def test_a_failed_save_reaches_the_caller():
    """The scanner only marks a read applied after `apply` returns, so a failed save is tried again on the next read."""
    updates = RosterUpdates(Store(fail=True), proposing({"raphael": promoted("raphael", "Fighter")}))
    with pytest.raises(OSError):
        updates.apply(run(), [reading("raphael", 20)])


def test_no_readings_no_write():
    store = Store()
    assert RosterUpdates(store, proposing({})).apply(run(), []).changes == []
    assert store.saves == []
