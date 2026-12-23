"""The safety net under every save (infrastructure/json_files.py) and the memory check in Settings
(infrastructure/runtime_services.py): what happens when a file is damaged, a write fails or the game can't be read."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import Request

from app.gamemem.fe3h import GameMemoryError
from app.infrastructure import json_files, runtime_services
from app.infrastructure.runtime_services import MemoryCheck, SystemAdapter
from app.infrastructure.settings import SettingsStore
from app.interface.api import events
from app.main import create_app


@pytest.fixture(autouse=True)
def _fresh_notices(monkeypatch):
    """Each test starts with no notices waiting and no file remembered as damaged or warned about."""
    monkeypatch.setattr(json_files, "NOTICES", [])
    monkeypatch.setattr(json_files, "_damaged", set())
    monkeypatch.setattr(json_files, "_warned", set())


def test_a_damaged_file_never_replaces_its_good_backup(tmp_path):
    path = tmp_path / "run.json"
    backup = tmp_path / "run.json.bak"
    backup.write_text('{"value": 1}', encoding="utf-8")
    path.write_text("{half a fi", encoding="utf-8")  # damaged on disk, never read this session
    json_files.atomic_write_text(path, '{"value": 2}', backup=True)
    assert json.loads(path.read_text(encoding="utf-8")) == {"value": 2}
    assert json.loads(backup.read_text(encoding="utf-8")) == {"value": 1}  # still the last good one


def test_a_good_file_becomes_the_backup_and_a_first_save_is_its_own(tmp_path):
    path = tmp_path / "settings.json"
    json_files.atomic_write_text(path, '{"value": 1}', backup=True)
    assert (tmp_path / "settings.json.bak").read_text(encoding="utf-8") == '{"value": 1}'  # no backup yet: this one
    json_files.atomic_write_text(path, '{"value": 2}', backup=True)
    assert (tmp_path / "settings.json.bak").read_text(encoding="utf-8") == '{"value": 1}'


def test_a_write_that_fails_part_way_leaves_the_old_file_and_no_temporary_one(tmp_path, monkeypatch):
    path = tmp_path / "run.json"
    path.write_text('{"value": 1}', encoding="utf-8")

    def full_disk(_fd):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(json_files.os, "fsync", full_disk)
    with pytest.raises(OSError, match="No space left"):
        json_files.atomic_write_text(path, '{"value": 2}')
    assert path.read_text(encoding="utf-8") == '{"value": 1}'
    assert [p.name for p in tmp_path.iterdir()] == ["run.json"]


def test_a_recovery_notice_is_shown_once_then_cleared(tmp_path):
    path = tmp_path / "settings.json"
    json_files.atomic_write_text(path, '{"value": 1}', backup=True)
    path.write_text("not json", encoding="utf-8")
    assert json_files.read_with_backup(path, json.loads) == {"value": 1}
    json_files._warned.clear()  # read again as if new: the same message is still only queued once
    json_files.read_with_backup(path, json.loads)
    notices = json_files.take_notices()
    assert notices == [f"{path.parent.name}/{path.name} couldn't be read. The last backup was loaded instead."]
    assert json_files.take_notices() == []


class FakeMemory:
    """A stand-in for gamemem.fe3h.GameMemory: reads what it's told, or fails as told, and notes it was closed."""

    instances: list[FakeMemory] = []

    def __init__(self, emulators, *, roster=b"", fail: Exception | None = None):
        self.emulators = emulators
        self.fail = fail
        self.roster = roster
        self.closed = False
        self.version = SimpleNamespace(name="1.2.0")
        self.emulator = SimpleNamespace(name="Eden")
        FakeMemory.instances.append(self)

    def read(self, battle: bool):
        assert battle is False
        if self.fail:
            raise self.fail
        return SimpleNamespace(roster=self.roster)

    def close(self):
        self.closed = True


def check_with(monkeypatch, tmp_path, *, units: int = 0, fail: Exception | None = None, emulator: str | None = "Eden"):
    FakeMemory.instances = []

    def memory(emulators):
        found = FakeMemory(emulators, fail=fail)
        if emulator is None:
            found.emulator = None
        return found

    monkeypatch.setattr(runtime_services, "GameMemory", memory)
    monkeypatch.setattr(runtime_services, "decode_roster", lambda roster: [object()] * units)
    result = MemoryCheck(SettingsStore(tmp_path / "settings.json")).check()
    assert FakeMemory.instances and all(m.closed for m in FakeMemory.instances)  # closed whatever happened
    return result


def test_the_memory_check_says_where_it_connected_and_how_many_units(monkeypatch, tmp_path):
    assert check_with(monkeypatch, tmp_path, units=12) == {
        "ok": True, "message": "Connected to FE3H 1.2.0 in Eden: 12 units in your army."}
    assert check_with(monkeypatch, tmp_path, units=1)["message"].endswith(": 1 unit in your army.")
    assert "in the emulator:" in check_with(monkeypatch, tmp_path, units=3, emulator=None)["message"]


def test_the_memory_check_passes_on_the_readers_own_explanation(monkeypatch, tmp_path):
    failed = check_with(monkeypatch, tmp_path, fail=GameMemoryError("Fire Emblem: Three Houses isn't running."))
    assert failed == {"ok": False, "message": "Fire Emblem: Three Houses isn't running."}


def test_the_memory_check_says_when_the_system_refuses(monkeypatch, tmp_path):
    failed = check_with(monkeypatch, tmp_path, fail=PermissionError(13, "Access is denied"))
    assert failed["ok"] is False and failed["message"].startswith("Can't read game memory: ")
    assert "Access is denied" in failed["message"]


def test_the_system_adapter_falls_back_to_nothing_when_the_os_refuses(monkeypatch, tmp_path):
    def no_home():
        raise RuntimeError("Could not determine home directory.")

    def no_user():
        raise OSError("no login name")

    monkeypatch.setattr(runtime_services.Path, "home", staticmethod(no_home))
    monkeypatch.setattr(runtime_services.getpass, "getuser", no_user)
    assert SystemAdapter.home_folder() == ""
    assert SystemAdapter.user_name() == ""
    assert SystemAdapter.text_lines(tmp_path / "missing.log") == []
    log = tmp_path / "tracker.log"
    log.write_bytes(b"first\nbad \xff byte\n")
    assert SystemAdapter.text_lines(log) == ["first", "bad � byte"]


def test_the_system_adapter_gives_the_home_folder_when_there_is_one():
    assert SystemAdapter.home_folder() == str(Path.home())


def test_the_window_is_told_when_a_backup_stood_in(tmp_path, monkeypatch):
    """Found before the window connects: with hello. Found later, when a page reads the file: on the open stream."""
    monkeypatch.setattr(json_files, "NOTICES", [])
    app = create_app(tmp_path, background=False)

    async def silent():
        await asyncio.sleep(60)

    async def connected(late: str) -> list[str]:
        request = Request({"type": "http", "app": app, "method": "GET", "path": "/api/events", "headers": []}, silent)
        stream = (await events(request)).body_iterator
        got = [await anext(stream)]
        json_files._notify(late)
        for message in ("event: auto\ndata: {}\n\n", "event: auto\ndata: {}\n\n", None):
            app.state.runtime.events._deliver(message)
        return got + [message async for message in stream]

    json_files._notify("runs/a.json")
    hello, *rest = asyncio.run(connected("battles/b.json"))
    assert hello == 'event: hello\ndata: {"notices": ["runs/a.json"]}\n\n'
    assert rest == ["event: auto\ndata: {}\n\n", 'event: notices\ndata: {"notices": ["battles/b.json"]}\n\n',
                    "event: auto\ndata: {}\n\n"]  # each told once
    assert json_files.NOTICES == []
