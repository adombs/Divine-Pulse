"""Dead units: the game's own "Is Dead" flag says who; the battle recordings say where they fell."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.domain import deaths
from app.domain.battle import Battle, BattleUnitStats, LogEntry
from app.domain.runs import Run
from app.domain.units import Death, Unit

START = datetime(2026, 11, 1, tzinfo=timezone.utc)


def battle(id: str, keys: list[str], log: list[LogEntry], *, day: int = 0, ended: bool = True) -> Battle:
    started = START + timedelta(days=day)
    return Battle(
        id=id,
        run_id="run",
        started_at=started,
        ended_at=started + timedelta(hours=1) if ended else None,
        units=[BattleUnitStats(key=k, name=k.title(), start_level=1, level=1, start={}, now={}) for k in keys],
        map_name="Battle in the Forest",
        scenario=82,
        log=log,
    )


def fell(key: str, step: int, by: str | None = None) -> LogEntry:
    return LogEntry(t=step * 10.0, turn=1, kind="fell", text=f"{key} fell.", unit=key, actor_id=f"a:{key}",
                    target_id=by, step=step)


def moved(key: str, step: int) -> LogEntry:
    return LogEntry(t=step * 10.0, turn=1, kind="move", text=f"{key} moved.", unit=key, actor_id=f"a:{key}", step=step)


UNITS = {"byleth": Unit(name="Byleth", game_id=0), "raphael": Unit(name="Raphael", game_id=20)}


def test_a_unit_the_game_marks_dead_is_dead_and_linked_to_where_it_fell():
    battles = [battle("b1", ["byleth", "raphael"], [moved("byleth", 1), fell("raphael", 4)])]
    changed = deaths.detect(UNITS, {0}, {20}, battles)
    assert list(changed) == ["raphael"]
    death = changed["raphael"].death
    assert death is not None and (death.battle_id, death.step, death.turn, death.t) == ("b1", 4, 1, 40.0)
    assert death.battle_name == "Battle in the Forest" and not death.manual


def test_the_dead_flag_decides_not_the_fall():
    """A fall with no dead flag (a restart, a Divine Pulse, Casual mode) is no death, missing from the army or not."""
    battles = [battle("b1", ["byleth", "raphael"], [fell("raphael", 4)])]
    assert deaths.detect(UNITS, {0, 20}, set(), battles) == {}
    assert deaths.detect(UNITS, {0}, set(), battles) == {}


def test_dead_with_no_recorded_fall_has_no_battle_to_link_to():
    changed = deaths.detect(UNITS, {0}, {20}, [])
    assert changed["raphael"].death is not None and changed["raphael"].death.battle_id is None


def test_the_link_goes_to_the_fall_that_stood_in_the_latest_battle():
    battles = [
        battle("b1", ["byleth", "raphael"], [fell("raphael", 4)]),  # restarted after this
        battle("b2", ["byleth", "raphael"], [moved("raphael", 1), fell("raphael", 6), moved("byleth", 7)], day=1),
    ]
    assert deaths.detect(UNITS, {0}, {20}, battles)["raphael"].death.battle_id == "b2"
    undone = [battle("b3", ["raphael"], [fell("raphael", 4), moved("raphael", 9)], day=2)]
    assert deaths.detect(UNITS, {0}, {20}, undone)["raphael"].death.battle_id is None


def test_a_unit_back_in_the_army_without_the_flag_is_alive_again_unless_marked_dead_by_hand():
    dead = {
        "raphael": Unit(name="Raphael", game_id=20, death=Death(battle_id="b1")),
        "hilda": Unit(name="Hilda", game_id=25, death=Death(battle_id="b1", manual=True)),
    }
    changed = deaths.detect(dead, {20, 25}, set(), None)
    assert list(changed) == ["raphael"] and changed["raphael"].death is None


def test_runs_saved_before_deaths_load_alive():
    run = Run.model_validate({"id": "run", "name": "Run", "units": {"raphael": {"name": "Raphael"}}})
    assert run.units["raphael"].death is None


def test_the_roster_dead_bit_is_read_from_the_slot_flags():
    import struct

    from app.gamemem import fe3h

    data = bytearray([0xFF] * fe3h.ROSTER_SIZE)
    for slot, (character, flags) in enumerate([(20, fe3h.IN_ARMY), (25, fe3h.IN_ARMY | fe3h.DEAD), (30, 0x02 | fe3h.DEAD)]):
        base = slot * fe3h.SLOT_SIZE
        struct.pack_into("<H", data, base + fe3h._CHARACTER, character)
        struct.pack_into("<I", data, base + fe3h._FLAGS, flags)
    assert fe3h.decode_dead(bytes(data)) == (25, 30)


def test_who_struck_the_blow_is_named():
    from app.domain.battle import EnemyStats

    b = battle("b1", ["byleth", "raphael"], [])
    b.enemy_stats = {
        3: EnemyStats(slot=3, label="Bandit 3", name="Bandit"),
        4: EnemyStats(slot=4, label="", name="Kostas"),
        5: EnemyStats(slot=5, label="", name=""),
    }
    cases = [
        ("e:3", "Bandit 3"),  # another army's unit: its label first
        ("e:4", "Kostas"),  # then its name
        ("e:5", None),  # neither: nobody to name
        ("e:9", None),  # a slot the battle doesn't know
        ("e:x", None),  # not a slot at all
        ("a:byleth", "Byleth"),  # one of yours (a stray hit, a guest's blow)
        ("a:lorenz", "lorenz"),  # one of yours not in this battle's list: its key
        ("x:1", None),  # neither side
        (None, None),  # nobody recorded
    ]
    for by, name in cases:
        b.log = [fell("raphael", 4, by=by)]
        assert deaths.final_fall("raphael", b).by == name, by


def test_a_unit_in_no_recorded_battle_falls_back_to_its_latest_fall_anywhere():
    # The latest finished battle is the only place the unit is listed in; with none, the link looks at every fall.
    elsewhere = battle("b1", ["byleth"], [fell("raphael", 4, by="e:1")])
    assert deaths.last_battle_fall("raphael", [elsewhere]) is None
    assert deaths.fall_of("raphael", [elsewhere]).battle_id == "b1"
    assert deaths.last_battle_fall("raphael", []) is None


def test_a_fall_in_a_battle_still_going_on_is_no_link_yet():
    going = battle("b2", ["raphael"], [fell("raphael", 4)], day=1, ended=False)
    assert deaths.last_battle_fall("raphael", [battle("b1", ["raphael"], [fell("raphael", 2)]), going]) is None
