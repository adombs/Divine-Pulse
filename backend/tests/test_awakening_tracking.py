"""A Fire Emblem Awakening run: its units are read from a Citra-family emulator; Three Houses runs are as before."""

from dataclasses import replace

import pytest

from app.bonuses import BonusTable
from app.config import BONUSES_FILE, SettingsStore
from app.events import EventBus
from app.gamemem.awakening import AwakeningItem, AwakeningSnapshot, AwakeningUnit
from app.gamemem.fe3h import ROSTER_SIZE, GameMemoryError, Snapshot
from app.infrastructure.awakening_tracking import OTHER_SAVE_MESSAGE, to_reading
from app.infrastructure.polling import NEEDS_IMPORT, Scanner
from app.infrastructure.runtime_services import MemoryCheck
from app.infrastructure.saved_models import Run
from app.storage import RunStore
from helpers.synthetic_roster import DATA


def item(id: int, name: str, uses: int = 30, full: int = 35, equipped: bool = False, type: str = "") -> AwakeningItem:
    return AwakeningItem(id, name, uses, full, equipped, type)


CHROM = AwakeningUnit(
    pid="PID_A", character=7, name="Chrom", class_name="Lord", gender="Male", level=1, exp=0, hp=20,
    stats=dict(hp=20, str=7, mag=1, dex=8, spd=8, lck=5, res=1, mv=5, **{"def": 7}),
    skills=("Dual Strike+",), weapon_exp={}, items=(item(3, "Steel Sword", equipped=True, type="sword"),), x=1, y=1,
    avatar=False, chapter_only=False,
)
AVATAR = replace(CHROM, pid="PID_AVATAR", character=1, name="Robin", class_name="Tactician", avatar=True)


class Emulator:
    name = "Lime3DS"


class Memory:
    emulator = Emulator()

    def __init__(self, *units):
        self.units, self.error, self.closed = units, None, 0

    def read(self):
        if self.error:
            raise GameMemoryError(self.error)
        return AwakeningSnapshot(tuple(self.units), ())

    def close(self):
        self.closed += 1


class ThreeHouses:
    def __init__(self):
        self.reads = self.closed = 0

    def read(self):
        self.reads += 1
        return Snapshot(DATA[:ROSTER_SIZE], DATA[ROSTER_SIZE:])

    def close(self):
        self.closed += 1


class Events(EventBus):
    def __init__(self):
        super().__init__()
        self.sent = []

    def publish(self, *args, **kwargs):
        self.sent.append(args)
        super().publish(*args, **kwargs)


def make(tmp_path, *units, game="fea"):
    settings = SettingsStore(tmp_path / "settings.json")
    store = RunStore(tmp_path / "runs")
    run = store.create("Test", game)
    settings.update(active_run_id=run.id)
    scanner = Scanner(
        store, settings, Events(), BonusTable.load(BONUSES_FILE),
        memory=ThreeHouses(), awakening_memory=Memory(*units),
    )
    return scanner, run.id


def ticks(scanner, n=2):
    for _ in range(n):
        scanner._tick()


def test_what_a_unit_carries_by_kind():
    bag = (item(15, "Falchion", 0, 0, type="sword"), item(133, "Heal", type="staff"), item(149, "Claws", type="monster"),
           item(152, "Vulnerary", 3, 3, type="item"), item(201, "Item 201", 9, 9))
    got = to_reading(replace(CHROM, items=bag)).abilities.inventory
    assert [(i.name, i.kind, i.weapon, i.full) for i in got] == [
        ("Falchion", "weapon", "sword", None), ("Heal", "weapon", "staff", 35), ("Claws", "weapon", None, 35),
        ("Vulnerary", "item", None, 3), ("Item 201", "other", None, 9)]


def test_weapon_types_survive_a_restart(tmp_path, monkeypatch):
    # Item 3 is something else in Three Houses, whose tables fill in the types of its own runs when they are loaded.
    monkeypatch.setattr("app.infrastructure.saved_models.weapon_kind", lambda kind, item: "gauntlets")
    scanner, run_id = make(tmp_path, CHROM)
    ticks(scanner)

    run = RunStore(tmp_path / "runs").get(run_id)

    assert [(i.name, i.weapon) for i in run.units["chrom"].inventory] == [("Steel Sword", "sword")]
    three_houses = Run.model_validate({**run.model_dump(), "game": "fe3h"})
    assert three_houses.units["chrom"].inventory[0].weapon == "gauntlets"


def test_units_are_read_without_an_import_after_two_reads_that_agree(tmp_path):
    scanner, run_id = make(tmp_path, CHROM, AVATAR)
    ticks(scanner, 1)
    assert scanner.store.get(run_id).units == {}
    ticks(scanner, 1)
    units = scanner.store.get(run_id).units
    assert set(units) == {"chrom", "robin"}
    chrom = units["chrom"]
    assert (chrom.game_id, chrom.class_name, chrom.gender, chrom.source) == (7, "Lord", "Male", "memory")
    assert chrom.displayed["str"] == 7 and chrom.displayed["mv"] == 5 and chrom.displayed["cha"] == 0
    assert "cha" not in to_reading(CHROM).values
    assert chrom.abilities == ["Dual Strike+"] and chrom.bonuses == {}
    assert [(i.name, i.kind, i.equipped, i.weapon) for i in chrom.inventory] == [("Steel Sword", "weapon", True, "sword")]
    assert scanner.auto_status()["state"] == "watching" and scanner.auto_status()["seeing"] == "2 units"
    assert scanner.memory.reads == 0


def test_level_exp_and_weapon_ranks_follow_the_game(tmp_path):
    scanner, run_id = make(tmp_path, replace(CHROM, level=3, exp=45, weapon_exp={"sword": 40, "lance": 0}))
    ticks(scanner)
    unit = scanner.store.get(run_id).units["chrom"]
    assert (unit.level, unit.exp) == (3, 45)
    assert {w: (p.rank, p.exp) for w, p in unit.weapon_ranks.items()} == {"sword": ("C", 5), "lance": ("E", 0)}
    # EXP alone is a change to save.
    scanner._awakening.memory.units = (replace(CHROM, level=3, exp=60, weapon_exp={"sword": 41, "lance": 0}),)
    ticks(scanner)
    unit = scanner.store.get(run_id).units["chrom"]
    assert (unit.exp, unit.weapon_ranks["sword"].exp) == (60, 6)
    # A promotion: the level starts over, and the new class uses other weapons.
    scanner._awakening.memory.units = (replace(CHROM, level=1, exp=0, class_name="Great Lord", weapon_exp={"lance": 15}),)
    ticks(scanner)
    unit = scanner.store.get(run_id).units["chrom"]
    assert (unit.level, unit.exp) == (1, 0)
    assert {w: (p.rank, p.exp) for w, p in unit.weapon_ranks.items()} == {"lance": ("D", 0)}


def test_hp_and_position_changes_alone_are_not_a_change(tmp_path):
    scanner, run_id = make(tmp_path, CHROM)
    ticks(scanner)
    before = scanner.store.get(run_id).updated_at
    for hp in (15, 9, 3):
        scanner._awakening.memory.units = (replace(CHROM, hp=hp, x=hp),)
        ticks(scanner, 1)
    assert scanner.store.get(run_id).updated_at == before


def test_a_chapters_stand_ins_are_skipped_and_nothing_is_marked_dead_or_gone(tmp_path):
    stand_in = replace(CHROM, pid="PID_P001", character=99, chapter_only=True)
    scanner, run_id = make(tmp_path, stand_in, CHROM, AVATAR)
    ticks(scanner)
    assert set(scanner.store.get(run_id).units) == {"chrom", "robin"}
    scanner._awakening.memory.units = (AVATAR,)
    ticks(scanner)
    chrom = scanner.store.get(run_id).units["chrom"]
    assert chrom.in_army and chrom.death is None


def test_names_and_skills_are_kept_as_the_game_has_them(tmp_path):
    # Spellings close to Three Houses names, and a skill that is a Three Houses ability too.
    unit = replace(CHROM, name="Bylet", skills=("Speed +2",))
    scanner, run_id = make(tmp_path, unit)
    ticks(scanner)
    stored = scanner.store.get(run_id).units["bylet"]
    assert stored.name == "Bylet" and stored.abilities == ["Speed +2"] and stored.bonuses == {}


def test_two_characters_with_one_name_are_two_units(tmp_path):
    scanner, run_id = make(tmp_path, CHROM, replace(AVATAR, name="Chrom"))
    ticks(scanner)
    scanner._awakening.memory.units = (replace(CHROM, hp=1), replace(AVATAR, name="Chrom"))
    ticks(scanner)
    units = scanner.store.get(run_id).units
    assert {k: u.game_id for k, u in units.items()} == {"chrom": 7, "chrom (2)": 1}


@pytest.mark.parametrize("other", [
    replace(AVATAR, name="Morgan"),
    replace(AVATAR, character=2, gender="Female"),
    None,
])
def test_another_saves_avatar_holds_the_run(tmp_path, other):
    scanner, run_id = make(tmp_path, CHROM, AVATAR)
    ticks(scanner)
    changed = replace(CHROM, class_name="Great Lord")
    scanner._awakening.memory.units = (changed, other) if other else (changed,)
    ticks(scanner, 4)
    units = scanner.store.get(run_id).units
    assert units["chrom"].class_name == "Lord" and set(units) == {"chrom", "robin"}
    status = scanner.auto_status()
    assert status["state"] == "error" and status["message"] == OTHER_SAVE_MESSAGE
    scanner._awakening.memory.units = (changed, AVATAR)
    ticks(scanner)
    assert scanner.store.get(run_id).units["chrom"].class_name == "Great Lord"
    assert scanner.auto_status()["state"] == "watching"


def test_a_read_error_is_shown(tmp_path):
    scanner, run_id = make(tmp_path, CHROM)
    ticks(scanner)
    scanner._awakening.memory.error = "Start Fire Emblem Awakening."
    ticks(scanner, 1)
    status = scanner.auto_status()
    assert (status["state"], status["message"]) == ("error", "Start Fire Emblem Awakening.")
    assert ("roster_warning", {"message": "Start Fire Emblem Awakening."}) in scanner.events.sent


def test_switching_runs_switches_games(tmp_path, roster_import):
    scanner, fea = make(tmp_path, CHROM)
    ticks(scanner)
    fe3h = scanner.store.create("Houses").id
    scanner.settings.update(active_run_id=fe3h)
    ticks(scanner)
    assert scanner._awakening.memory.closed == 1 and scanner.memory.reads == 2
    assert len(scanner.store.get(fe3h).units) > 1
    assert "chrom" not in scanner.store.get(fe3h).units
    scanner.settings.update(active_run_id=fea)
    ticks(scanner)
    assert scanner.memory.closed == 2 and scanner.memory.reads == 2  # let go at each switch to Awakening
    assert scanner.auto_status()["seeing"] == "1 unit"
    assert set(scanner.store.get(fea).units) == {"chrom"}


def test_a_three_houses_run_never_reads_awakening(tmp_path):
    scanner, _ = make(tmp_path, CHROM, game="fe3h")
    scanner._awakening.memory.error = "must not be read"
    ticks(scanner)
    assert scanner.auto_status()["message"] != "must not be read"
    assert scanner.auto_status()["message"] in (NEEDS_IMPORT, "")
    assert scanner._awakening.memory.closed == 0


def test_the_runs_game_is_looked_up_once_until_the_run_changes(tmp_path, monkeypatch):
    scanner, run_id = make(tmp_path)
    gets = []
    original = scanner.store.get
    monkeypatch.setattr(scanner.store, "get", lambda i: gets.append(i) or original(i))
    for _ in range(5):
        assert scanner._awakening.game_of(run_id) == "fea"
    assert len(gets) <= 1
    scanner.store.delete(run_id)
    assert scanner.store.create("Test").id == run_id  # the same ID, another game
    assert scanner._awakening.game_of(run_id) == "fe3h"


def test_memory_check_counts_the_awakening_army(tmp_path):
    scanner, _ = make(tmp_path)
    memory = Memory(CHROM, AVATAR, replace(CHROM, chapter_only=True))
    check = MemoryCheck(scanner.settings, scanner.store, lambda: memory)
    assert check.check() == {
        "ok": True, "message": "Connected to Fire Emblem Awakening in Lime3DS: 2 units in your army.",
    }
    memory.error = "No Citra found."
    assert check.check() == {"ok": False, "message": "No Citra found."}
    assert memory.closed == 2
