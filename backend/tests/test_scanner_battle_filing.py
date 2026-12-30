"""The tracker filing and recording a battle when it ends (infrastructure/polling.py's Scanner): a run deleted
mid-battle, a battle file that fails to save, duplicate battles settled or left alone, and the raw recording started
and stopped with the battle. Stand-in battle store and recorder; no game."""

from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from app.bonuses import BonusTable
from app.config import BONUSES_FILE, SettingsStore
from app.domain.battle import Battle
from app.events import EventBus
from app.gamemem.recorder import BattleRecorder
from app.infrastructure import polling
from app.infrastructure.polling import Scanner
from app.storage import RunStore

from test_memory_mode import FakeMemory

STARTED = datetime(2026, 12, 1, tzinfo=timezone.utc)


class Battles:
    """A battle store that records what it was asked to do."""

    def __init__(self, fail_add: bool = False):
        self.fail_add = fail_add
        self.calls: list[tuple] = []
        self.filed: dict[str, list[Battle]] = {}
        self.moved: list[str] = []

    def add(self, battle):
        self.calls.append(("add", battle.id))
        if self.fail_add:
            raise OSError("disk full")
        self.filed.setdefault(battle.run_id, []).append(battle)

    def clear_active(self, run_id):
        self.calls.append(("clear_active", run_id))

    def list(self, run_id):
        return list(self.filed.get(run_id, []))

    def discard(self, run_id, ids):
        self.calls.append(("discard", tuple(ids)))
        return list(self.moved)


class Recorder:
    def __init__(self, keep: int = 3, recording: bool = False):
        self.keep, self.recording = keep, recording
        self.calls: list[tuple] = []

    def start(self, name):
        self.calls.append(("start", name))
        self.recording = True

    def stop(self):
        self.calls.append(("stop",))
        self.recording = False

    def record(self, capture, t, note=None):
        self.calls.append(("record", capture, note))
        return True


class Events(EventBus):
    def __init__(self):
        super().__init__()
        self.published: list[tuple[str, object]] = []

    def publish(self, event, data=None):
        self.published.append((event, data))


@pytest.fixture
def scanner(tmp_path, roster_import):
    settings = SettingsStore(tmp_path / "settings.json")
    store = RunStore(tmp_path / "runs")
    run = store.create("Test run")
    settings.update(active_run_id=run.id)
    sc = Scanner(store, settings, Events(), BonusTable.load(BONUSES_FILE), memory=FakeMemory(), battles=Battles(),
                 recorder=Recorder())
    sc.run_id = run.id
    return sc


def battle(run_id: str, ident: str = "b1", **fields) -> Battle:
    return Battle(id=ident, run_id=run_id, started_at=STARTED, **fields)


# _save_battle


def test_nothing_is_filed_without_a_battle_store(scanner):
    scanner.battle_store = None
    scanner._save_battle(battle(scanner.run_id))  # nothing to call, nothing raised


def test_a_battle_whose_run_was_deleted_is_cleared_not_filed(scanner):
    scanner._save_battle(battle("deleted-run"))
    assert scanner.battle_store.calls == [("clear_active", "deleted-run")]


def test_a_battle_that_fails_to_save_keeps_its_in_progress_copy(scanner, monkeypatch, caplog):
    scanner.battle_store.fail_add = True
    monkeypatch.setattr(scanner, "_settle_duplicates", lambda b: pytest.fail("nothing to settle"))
    scanner._mem_applied = ("run", "snapshot")
    scanner._save_battle(battle(scanner.run_id))
    assert scanner.battle_store.calls == [("add", "b1")]  # not cleared: the in-progress copy is kept for next time
    assert "Could not save the battle" in caplog.text
    assert scanner._mem_applied == ("run", "snapshot")


def test_a_filed_battle_is_settled_and_the_roster_read_again(scanner, monkeypatch):
    settled = []
    monkeypatch.setattr(scanner, "_settle_duplicates", lambda b: settled.append(b.id))
    scanner._mem_applied = ("run", "snapshot")
    scanner._save_battle(battle(scanner.run_id))
    assert scanner.battle_store.calls == [("add", "b1"), ("clear_active", scanner.run_id)]
    assert settled == ["b1"]
    assert scanner._mem_applied is None  # the next read applies the roster again, to link a fall to this battle


# _settle_duplicates


def group(battles, kept):
    return SimpleNamespace(name="The Battle of Garreg Mach", battles=battles, kept=lambda mode: kept)


def test_ask_leaves_duplicates_alone(scanner, monkeypatch):
    scanner.settings.update(duplicate_battles="ask")
    monkeypatch.setattr(polling.duplicates, "group_of", lambda *a: pytest.fail("not looked at"))
    scanner._settle_duplicates(battle(scanner.run_id))
    assert scanner.events.published == []


@pytest.mark.parametrize("case", ["no group", "no best", "nothing moved"])
def test_nothing_is_announced_when_there_is_nothing_to_set_aside(scanner, monkeypatch, case):
    first, second = battle(scanner.run_id, "b1"), battle(scanner.run_id, "b2")
    found = None if case == "no group" else group([first, second], None if case == "no best" else second)
    monkeypatch.setattr(polling.duplicates, "group_of", lambda *a: found)
    monkeypatch.setattr(polling, "relink_deaths", lambda *a: pytest.fail("no deaths to relink"))
    scanner._settle_duplicates(second)
    assert scanner.events.published == []
    if case == "nothing moved":
        assert scanner.battle_store.calls == [("discard", ("b1",))]


@pytest.mark.parametrize("mode", ["keep_best", "keep_latest"])
def test_a_settled_group_relinks_deaths_and_says_what_was_set_aside(scanner, monkeypatch, mode):
    scanner.settings.update(duplicate_battles=mode)
    first, second = battle(scanner.run_id, "b1"), battle(scanner.run_id, "b2", turn=7)
    modes = []
    monkeypatch.setattr(polling.duplicates, "group_of", lambda *a: SimpleNamespace(
        name="The Battle of Garreg Mach", battles=[first, second], kept=lambda m: modes.append(m) or second))
    relinked = []
    monkeypatch.setattr(polling, "relink_deaths", lambda store, run_id, battles, events: relinked.append(run_id))
    scanner.battle_store.moved = ["b1"]
    scanner._settle_duplicates(second)
    assert modes == [mode]
    assert relinked == [scanner.run_id]
    assert scanner.events.published == [
        ("battle", {"active": False, "history": True}),
        ("duplicate_battles", {"run_id": scanner.run_id, "name": "The Battle of Garreg Mach", "kept": "b2",
                               "kept_turn": 7, "discarded": ["b1"]}),
    ]


def test_a_kept_battle_without_a_turn_is_announced_with_turn_0(scanner, monkeypatch):
    first, second = battle(scanner.run_id, "b1"), battle(scanner.run_id, "b2")
    monkeypatch.setattr(polling.duplicates, "group_of", lambda *a: group([first, second], second))
    monkeypatch.setattr(polling, "relink_deaths", lambda *a: None)
    scanner.battle_store.moved = ["b1"]
    scanner._settle_duplicates(second)
    assert scanner.events.published[-1][1]["kept_turn"] == 0


def test_a_failure_while_settling_is_logged_not_raised(scanner, monkeypatch, caplog):
    monkeypatch.setattr(polling.duplicates, "group_of", lambda *a: (_ for _ in ()).throw(ValueError("bad group")))
    scanner._settle_duplicates(battle(scanner.run_id))
    assert "Could not settle the duplicate battles" in caplog.text
    assert scanner.events.published == []


# _record_battle


def in_battle(scanner, **fields):
    scanner._battles.battle = battle(scanner.run_id, "b9", **fields)


def test_nothing_is_recorded_without_a_recorder(scanner):
    scanner.recorder = None
    in_battle(scanner)
    scanner._record_battle()


def test_the_recording_stops_when_the_battle_ends(scanner):
    scanner.recorder.recording = True
    scanner._battles.battle = None
    scanner._record_battle()
    assert scanner.recorder.calls == [("stop",)]


def test_the_recording_stops_when_recordings_are_turned_off(scanner):
    scanner.recorder.recording, scanner.recorder.keep = True, 0
    in_battle(scanner)
    scanner._record_battle()
    assert scanner.recorder.calls == [("stop",)]


def test_nothing_happens_outside_a_battle_with_no_recording(scanner):
    scanner._battles.battle = None
    scanner._record_battle()
    assert scanner.recorder.calls == []


def test_a_reader_that_cannot_capture_starts_the_recording_but_saves_no_frame(scanner):
    in_battle(scanner)
    scanner._record_battle()
    assert scanner.recorder.calls == [("start", f"{scanner.run_id}-b9")]


def test_each_frame_is_recorded_with_the_battle_so_far(scanner):
    capture = {"globals": b"g"}
    scanner.memory.capture_battle = lambda: capture
    in_battle(scanner, divine_pulses=2)
    scanner._record_battle()
    scanner._record_battle()
    start, first, second = scanner.recorder.calls
    assert start == ("start", f"{scanner.run_id}-b9")  # started once
    assert first[0] == "record" and first[1] is capture and first == second
    assert first[2] == {"events": 0, "divine_pulses": 2, "enemies": scanner._battles.battle.enemies_now,
                        "level_ups": scanner._battles.battle.level_ups}


def test_an_empty_capture_saves_no_frame(scanner):
    scanner.memory.capture_battle = lambda: None
    in_battle(scanner)
    scanner._record_battle()
    assert [call[0] for call in scanner.recorder.calls] == ["start"]


def test_a_recordings_folder_that_cannot_be_written_does_not_stop_the_tracking(scanner, tmp_path):
    folder = tmp_path / "battle-recordings"
    folder.write_text("a file where the folder should be")
    scanner.recorder, scanner.battle_store = BattleRecorder(folder), None
    scanner.memory.in_battle = (22,)
    for _ in range(4):
        scanner._tick()
    assert scanner._battles.active and not scanner.recorder.recording
    assert scanner.auto_status()["state"] == "watching"
    assert scanner.store.get(scanner.run_id).units  # the roster syncs as ever


# _end_battle


def test_ending_a_battle_stops_the_recording_files_it_and_says_so(scanner, monkeypatch):
    finished = battle(scanner.run_id, "b5")
    monkeypatch.setattr(scanner._battles, "end", lambda: finished)
    saved = []
    monkeypatch.setattr(scanner, "_save_battle", lambda b: saved.append(b.id))
    scanner._battle_sample = object()
    scanner._end_battle()
    assert scanner.recorder.calls == [("stop",)]
    assert saved == ["b5"] and scanner._battle_sample is None
    assert scanner.events.published == [("battle", {"active": False})]


def test_ending_when_no_battle_was_open_files_nothing(scanner, monkeypatch):
    monkeypatch.setattr(scanner._battles, "end", lambda: None)
    monkeypatch.setattr(scanner, "_save_battle", lambda b: pytest.fail("nothing to file"))
    scanner._end_battle()
    assert scanner.recorder.calls == [("stop",)] and scanner.events.published == []
