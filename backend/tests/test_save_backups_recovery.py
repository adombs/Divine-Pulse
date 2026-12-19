"""Game Saves when something goes wrong (infrastructure/save_backups.py): what the player is told, and that neither the
save folder nor the snapshots are left half-changed."""

import json
import shutil
from pathlib import Path

import pytest

from app.infrastructure import save_backups
from app.infrastructure.save_backups import DELETED_FOLDER, PARTIAL, SnapshotError

from test_save_backups import make, snapshots, write


def saves_now(saves: Path) -> dict[str, bytes]:
    return {p.relative_to(saves).as_posix(): p.read_bytes() for p in saves.rglob("*") if p.is_file()}


def one_snapshot(tmp_path):
    """A save folder with two saves, and a manual snapshot of it."""
    saves, dest, backups, state = make(tmp_path)
    write(saves / "slot00", b"chapter 1", 1_000_000)
    write(saves / "system", b"sys", 1_000_000)
    source = backups.status()["saves"][0]["id"]
    snap = backups.take(source)
    return saves, dest, backups, source, snap


# Back up now


def test_back_up_now_says_when_the_save_folder_is_gone(tmp_path):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)
    source = backups.status()["saves"][0]["id"]
    shutil.rmtree(saves)
    with pytest.raises(SnapshotError, match="isn't there"):
        backups.take(source)
    # A folder that is gone and was never backed up isn't listed.
    assert backups.status()["saves"] == []


def test_back_up_now_says_when_there_are_no_saves_yet(tmp_path):
    saves, dest, backups, _ = make(tmp_path)
    [save] = backups.status()["saves"]
    assert save["found"] and save["snapshots"] == []
    with pytest.raises(SnapshotError, match="no saves to back up"):
        backups.take(save["id"])
    assert not dest.exists() or snapshots(dest) == []


def test_back_up_now_gives_up_while_the_game_keeps_writing(tmp_path, monkeypatch):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)
    source = backups.status()["saves"][0]["id"]
    marks = save_backups._marks
    calls = iter(range(1_000))
    # Every look at the folder finds a newer save than the one before.
    monkeypatch.setattr(
        save_backups, "_marks", lambda files: {n: (m + next(calls), s) for n, (m, s) in marks(files).items()}
    )
    waits = []
    backups._sleep = waits.append
    with pytest.raises(SnapshotError, match="kept writing"):
        backups.take(source)
    assert len(waits) == 10
    assert not dest.exists() or snapshots(dest) == []


def test_a_save_that_cant_be_read_waits_for_the_next_pass(tmp_path, monkeypatch):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)
    read_bytes = Path.read_bytes

    def locked(path):
        if path.name == "slot00" and path.parent == saves:
            raise PermissionError("in use")
        return read_bytes(path)

    monkeypatch.setattr(Path, "read_bytes", locked)
    assert backups.back_up() == 0
    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    assert backups.back_up() == 1
    assert snapshots(dest) == [("Automatic", {"slot00": b"a"})]


def test_an_interrupted_snapshot_leaves_nothing_half_written(tmp_path, monkeypatch):
    saves, dest, backups, _ = make(tmp_path)
    write(saves / "slot00", b"a", 1_000_000)
    write(saves / "system", b"s", 1_000_000)
    source = backups.status()["saves"][0]["id"]
    utime, calls = save_backups.os.utime, []

    def disk_full(path, *args, **kwargs):
        calls.append(path)
        if len(calls) == 2:
            raise OSError(28, "No space left on device")
        return utime(path, *args, **kwargs)

    monkeypatch.setattr(save_backups.os, "utime", disk_full)
    with pytest.raises(OSError):
        backups.take(source)
    assert list(dest.iterdir()) == []
    assert saves_now(saves) == {"slot00": b"a", "system": b"s"}


# Restore


def test_a_snapshot_naming_a_file_outside_its_folder_restores_nothing(tmp_path):
    saves, dest, backups, source, snap = one_snapshot(tmp_path)
    write(saves / "slot00", b"chapter 2", 1_000_100)
    record_file = dest / snap["id"] / "snapshot.json"
    record = json.loads(record_file.read_text(encoding="utf-8"))
    record["files"]["../escaped"] = record["files"]["slot00"]
    record_file.write_text(json.dumps(record), encoding="utf-8")
    with pytest.raises(SnapshotError, match="outside its folder"):
        backups.restore(source, snap["id"])
    assert saves_now(saves) == {"slot00": b"chapter 2", "system": b"sys"}
    assert not (saves.parent / "escaped").exists()


def test_a_snapshot_missing_a_file_restores_nothing(tmp_path):
    saves, dest, backups, source, snap = one_snapshot(tmp_path)
    write(saves / "slot00", b"chapter 2", 1_000_100)
    (dest / snap["id"] / "system").unlink()
    with pytest.raises(SnapshotError, match="missing system"):
        backups.restore(source, snap["id"])
    assert saves_now(saves) == {"slot00": b"chapter 2", "system": b"sys"}
    assert [kind for kind, _ in snapshots(dest)] == ["Manual"]  # no "Before restore" copy either


# Delete and Undo


def test_undo_refuses_when_a_snapshot_of_that_name_is_back(tmp_path):
    saves, dest, backups, source, snap = one_snapshot(tmp_path)
    backups.delete(source, snap["id"])
    shutil.copytree(dest / DELETED_FOLDER / snap["id"], dest / snap["id"])
    with pytest.raises(SnapshotError, match="already there"):
        backups.undelete(source, snap["id"])
    # Deleting it again replaces the copy waiting for Undo, which then brings that one back.
    (dest / snap["id"] / "marker").write_bytes(b"second")
    backups.delete(source, snap["id"])
    assert (dest / DELETED_FOLDER / snap["id"] / "marker").read_bytes() == b"second"
    backups.undelete(source, snap["id"])
    assert (dest / snap["id"] / "marker").read_bytes() == b"second"


def test_start_up_tidy_clears_unfinished_snapshots_but_keeps_one_undo_can_bring_back(tmp_path):
    saves, dest, backups, source, snap = one_snapshot(tmp_path)
    unfinished = dest / f"2026-01-01 000000 Automatic{PARTIAL}"
    unfinished.mkdir()
    (unfinished / "slot00").write_bytes(b"half")
    backups.delete(source, snap["id"])
    write(saves / "slot00", b"chapter 2", 1_000_100)
    assert backups.back_up() == 1  # the first automatic pass tidies the folder
    assert not unfinished.exists()
    assert (dest / DELETED_FOLDER / snap["id"]).is_dir()
    backups.undelete(source, snap["id"])
    assert sorted(s["kind"] for s in backups.status()["saves"][0]["snapshots"]) == ["auto", "manual"]
