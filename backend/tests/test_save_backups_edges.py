"""Game Saves at the edges (infrastructure/save_backups.py): odd save indexes, finding the game while it runs, the
background thread, and files or folders the app can't read or remove. Nothing here may raise: a backup that fails is
logged and tried again on the next pass."""

import struct
import threading
from pathlib import Path

from app.domain.settings import Settings
from app.infrastructure import save_backups
from app.infrastructure.save_backups import (
    DELETED_FOLDER,
    LEGACY_FOLDER,
    SNAPSHOT_FILE,
    TITLE_ID,
    SaveBackups,
    _label,
    find_save_folders,
    game_is_running,
    program_save_folders,
    running_save_folders,
    ryujinx_save_folders,
)

from test_save_backups import FakeSettings, imkvdb, make, snapshots, write

INDEX = Path("bis/system/save/8000000000000000/0/imkvdb.arc")


def ryujinx_save(root: Path, save_id: int) -> Path:
    folder = root / "bis/user/save" / f"{save_id:016x}" / "0"
    folder.mkdir(parents=True)
    return folder


def autos(dest: Path) -> list[str]:
    return [kind for kind, _ in snapshots(dest) if kind == "Automatic"]


# Ryujinx's save index


def test_a_file_that_isnt_a_ryujinx_save_index_finds_nothing(tmp_path):
    ryujinx_save(tmp_path, 1)
    (tmp_path / INDEX).parent.mkdir(parents=True)
    (tmp_path / INDEX).write_bytes(b"ZIP!" + imkvdb((int(TITLE_ID, 16), 1))[4:])
    assert ryujinx_save_folders(tmp_path) == []
    (tmp_path / INDEX).write_bytes(b"IMKV")  # too short for a count
    assert ryujinx_save_folders(tmp_path) == []


def test_reading_the_index_stops_at_an_entry_too_small_to_hold_ids(tmp_path):
    fe3h = ryujinx_save(tmp_path, 1)
    ryujinx_save(tmp_path, 2)
    (tmp_path / INDEX).parent.mkdir(parents=True)
    good = imkvdb((int(TITLE_ID, 16), 1))
    broken = b"IMEN" + struct.pack("<II", 4, 4) + b"\0" * 8  # 4-byte key and value: not an ID
    later = imkvdb((int(TITLE_ID, 16), 2))[12:]
    (tmp_path / INDEX).write_bytes(good[:8] + struct.pack("<I", 3) + good[12:] + broken + later)
    assert ryujinx_save_folders(tmp_path) == [fe3h]  # the entry after the broken one isn't trusted


def test_an_index_entry_for_a_save_that_isnt_there_or_is_listed_twice(tmp_path):
    fe3h = ryujinx_save(tmp_path, 3)
    (tmp_path / INDEX).parent.mkdir(parents=True)
    title = int(TITLE_ID, 16)
    (tmp_path / INDEX).write_bytes(imkvdb((title, 9), (title, 3), (title, 3)))  # 9 was deleted
    assert ryujinx_save_folders(tmp_path) == [fe3h]


def test_backup_folder_names(tmp_path):
    astris = tmp_path / "Containers/V380-Ori.Astris/Data/bis/user/save/00000000000000a1/0"
    assert _label(astris) == "Astris - 00000000000000a1"
    assert _label(Path("D:/Games/FE3H Recomp v0.1.8/save")) == "FE3H Recomp v0.1.8 - save"
    assert _label(Path("D:/")) == "D"  # a drive root: no folder separators or colon in the name
    assert ":" not in _label(Path("C:/a:b/save")) and "?" not in _label(Path("/x/wh?/save"))


# Finding the game's saves while it runs


def test_save_folders_of_the_running_emulator(tmp_path, monkeypatch):
    from app.system import memory

    recomp = tmp_path / "Recomp"
    (recomp / "save").mkdir(parents=True)
    asked = []

    def paths(names):
        asked.append(names)
        return [str(recomp / "fe3hrecomp.exe"), str(recomp / "fe3hrecomp.exe")]

    monkeypatch.setattr(memory, "process_paths", paths)
    assert running_save_folders() == [recomp / "save"]
    assert {"fe3hrecomp.exe", "eden.exe", "ryujinx.exe"} <= asked[0]

    def fails(names):
        raise OSError("access denied")

    monkeypatch.setattr(memory, "process_paths", fails)
    assert running_save_folders() == []


def test_find_save_folders_lists_each_folder_once(tmp_path, monkeypatch):
    eden, ryu, portable = tmp_path / "eden", tmp_path / "ryu", tmp_path / "portable"
    monkeypatch.setattr(save_backups, "eden_save_folders", lambda: [eden])
    monkeypatch.setattr(save_backups, "ryujinx_roots", lambda: [tmp_path / "root"])
    monkeypatch.setattr(save_backups, "ryujinx_save_folders", lambda root: [ryu])
    monkeypatch.setattr(save_backups, "running_save_folders", lambda: [eden, portable])  # Eden found both ways
    assert find_save_folders() == [eden, ryu, portable]


def test_a_portable_ryujinx_or_an_eden_without_saves_finds_nothing(tmp_path):
    (tmp_path / "Eden/user/nand/user/save/0000000000000000").mkdir(parents=True)  # no profile yet
    programs = [str(tmp_path / "Ryujinx" / "Ryujinx.exe"), str(tmp_path / "Eden" / "eden.exe"),
                str(tmp_path / "Nowhere" / "fe3hrecomp.exe")]
    assert program_save_folders(programs) == []


def test_whether_the_game_is_running(monkeypatch):
    from app.system import memory

    seen = []
    monkeypatch.setattr(memory, "find_processes", lambda names: seen.append(names) or [(42, "eden.exe")])
    assert game_is_running() is True
    assert {"eden.exe", "ryujinx.exe", "fe3hrecomp.exe"} <= seen[0]
    monkeypatch.setattr(memory, "find_processes", lambda names: [])
    assert game_is_running() is False

    def fails(names):
        raise OSError("no process list")

    monkeypatch.setattr(memory, "find_processes", fails)
    assert game_is_running() is False  # restoring is allowed when it can't be told


# Automatic passes


def test_an_empty_save_folder_is_not_backed_up(tmp_path):
    saves, dest, backups, _ = make(tmp_path)
    assert backups.back_up() == 0
    assert not dest.exists() or autos(dest) == []


def test_a_save_still_being_written_waits_for_the_next_pass(tmp_path):
    now = [2_000_000_000.0]
    saves, dest, backups, _ = make(tmp_path, clock=lambda: now[0])
    write(saves / "slot00", b"a", 2_000_000_000 - 1)  # one second ago
    assert backups.back_up() == 0
    now[0] += 5
    assert backups.back_up() == 1
    assert snapshots(dest) == [("Automatic", {"slot00": b"a"})]


def test_fewer_snapshots_to_keep_prunes_at_once_without_new_saves(tmp_path):
    saves, dest, backups, _ = make(tmp_path, keep=5)
    for n in range(4):
        write(saves / "slot00", bytes([65 + n]), 1_000_000 + n * 100)
        assert backups.back_up() == 1
    assert len(autos(dest)) == 4
    backups.settings.value = Settings(save_backups=1)
    assert backups.back_up() == 0  # nothing new to copy
    assert [files for _, files in snapshots(dest)] == [{"slot00": b"C"}, {"slot00": b"D"}]  # newest + 1 older


def test_saves_that_cant_be_listed_or_read_are_skipped_for_now(tmp_path, monkeypatch):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)

    def unlistable(self, pattern):
        raise PermissionError("locked")

    with monkeypatch.context() as m:
        m.setattr(Path, "rglob", unlistable)
        assert backups.back_up() == 0

    real_stat = Path.stat

    def stat(self, **kwargs):
        if self.name == "slot00":
            raise PermissionError("locked")
        return real_stat(self, **kwargs)

    with monkeypatch.context() as m:
        m.setattr(Path, "stat", stat)
        assert backups.back_up() == 0
    assert backups.back_up() == 1  # readable again: backed up on the next pass


def test_an_old_snapshot_that_cant_be_removed_is_left_and_backups_go_on(tmp_path, monkeypatch, caplog):
    saves, dest, backups, _ = make(tmp_path, keep=1)

    def refuses(path, *args, **kwargs):
        raise PermissionError("in use")

    monkeypatch.setattr(save_backups.shutil, "rmtree", refuses)
    for n in range(3):
        write(saves / "slot00", bytes([65 + n]), 1_000_000 + n * 100)
        assert backups.back_up() == 1
    assert len(autos(dest)) == 3
    assert "Couldn't remove the old save snapshot" in caplog.text


# Start-up tidy


def test_start_up_tidy_clears_what_an_earlier_run_deleted(tmp_path):
    saves, dest, backups, _ = make(tmp_path)
    (dest / DELETED_FOLDER / "2026-01-01 000000 Manual").mkdir(parents=True)  # Undo left with the closed app
    write(saves / "slot00", b"a", 1_000_000)
    assert backups.back_up() == 1
    assert not (dest / DELETED_FOLDER).exists()


def test_start_up_tidy_keeps_going_past_a_folder_it_cant_move(tmp_path, monkeypatch, caplog):
    saves, dest, backups, _ = make(tmp_path)
    old, other = dest / "slot00 copy", dest / "slot01 copy"  # 1.5.2's copies: folders without snapshot.json
    for folder in (old, other):
        folder.mkdir(parents=True)
    (dest / "notes.txt").write_text("not a folder")
    real_rename = Path.rename

    def rename(self, target):
        if self.name == "slot00 copy":
            raise PermissionError("in use")
        return real_rename(self, target)

    monkeypatch.setattr(Path, "rename", rename)
    write(saves / "slot00", b"a", 1_000_000)
    assert backups.back_up() == 1
    assert old.is_dir() and (dest / LEGACY_FOLDER / "slot01 copy").is_dir()
    assert (dest / "notes.txt").exists()
    assert "Couldn't tidy the save backups" in caplog.text
    assert all((f / SNAPSHOT_FILE).exists() for f in dest.iterdir() if f.name.endswith("Automatic"))


def test_save_folders_found_are_used_even_if_they_cant_be_remembered(tmp_path):
    saves = tmp_path / "saves"
    saves.mkdir()
    (tmp_path / "backups").write_text("a file where the backups folder should be")
    backups = SaveBackups(FakeSettings(), tmp_path / "backups", lambda: [saves])
    assert backups.sources() == [saves]


# The background thread


def test_the_background_thread_keeps_going_after_a_failed_pass(tmp_path, caplog):
    _, _, backups, _ = make(tmp_path)
    calls = []

    def back_up():
        calls.append("back up")
        raise RuntimeError("disk full")

    def erase_deleted(everything=False):
        calls.append("erase everything" if everything else "erase")
        if len(calls) == 2:
            raise RuntimeError("in use")
        if len(calls) >= 4:
            backups._stop.set()
        backups._wake.set()  # don't wait the 10 seconds between passes

    backups.back_up, backups.erase_deleted = back_up, erase_deleted
    backups._wake.set()
    backups.start()
    backups.start()  # already running: no second thread
    assert sum(t.name == "save-backups" for t in threading.enumerate()) <= 1
    backups._thread.join(timeout=5)
    assert not backups._thread.is_alive()
    assert calls[:4] == ["back up", "erase", "back up", "erase"]
    assert "Backing up the game saves failed" in caplog.text
    assert "Erasing deleted save snapshots failed" in caplog.text
    backups.stop()  # closing the app erases what Undo could still bring back
    assert calls[-1] == "erase everything"


def test_stopping_before_starting_only_erases(tmp_path):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)
    source = backups.status()["saves"][0]["id"]
    snap = backups.take(source)
    backups.delete(source, snap["id"])
    backups.stop()
    assert not (dest / DELETED_FOLDER / snap["id"]).exists()


# Two save folders with the same last names


def two_ryujinx(tmp_path):
    """An installed and a portable Ryujinx, each with FE3H as its save number 1."""
    installed = ryujinx_save(tmp_path / "Roaming/Ryujinx", 1)
    portable = ryujinx_save(tmp_path / "Games/Ryujinx/portable", 1)
    write(installed / "slot00", b"installed", 1_000)
    write(portable / "slot00", b"portable", 1_000)
    return installed, portable


def test_two_emulators_with_the_same_save_number_keep_their_snapshots_apart(tmp_path):
    """Both were "Ryujinx - 0000000000000001": restoring the portable one's snapshot overwrote the installed saves."""
    installed, portable = two_ryujinx(tmp_path)
    backups = SaveBackups(FakeSettings(), tmp_path / "backups", find_sources=lambda: [installed, portable],
                          game_running=lambda: False)
    assert backups.back_up() == 2
    first, second = backups.status()["saves"]
    assert first["id"] == "Ryujinx - 0000000000000001"  # as before, so its older snapshots stay with it
    assert second["id"].startswith("Ryujinx - 0000000000000001 (") and second["path"] == str(portable)
    assert [len(s["snapshots"]) for s in (first, second)] == [1, 1]

    write(portable / "slot00", b"portable, later", 2_000)
    backups.restore(second["id"], second["snapshots"][0]["id"])
    assert (portable / "slot00").read_bytes() == b"portable"
    assert (installed / "slot00").read_bytes() == b"installed"


def test_a_save_folder_keeps_its_backups_name_between_starts(tmp_path):
    installed, portable = two_ryujinx(tmp_path)

    def ids(found, **settings):
        backups = SaveBackups(FakeSettings(**settings), tmp_path / "backups", find_sources=lambda: found,
                              game_running=lambda: False)
        backups.back_up()
        return {s["path"]: s["id"] for s in backups.status()["saves"]}

    before = ids([installed, portable])
    assert ids([portable, installed]) == before
    assert ids([portable]) == before
    # The portable folder chosen in Settings: still its own backups, not the installed one's.
    assert ids([], save_folder=str(portable)) == {str(portable): before[str(portable)]}


def test_one_folder_found_by_two_paths_shares_its_backups(tmp_path):
    installed, _ = two_ryujinx(tmp_path)
    again = tmp_path / "Games" / ".." / installed.relative_to(tmp_path)
    backups = SaveBackups(FakeSettings(), tmp_path / "backups", find_sources=lambda: [installed, again],
                          game_running=lambda: False)
    assert backups.back_up() == 1
    assert {s["id"] for s in backups.status()["saves"]} == {"Ryujinx - 0000000000000001"}
