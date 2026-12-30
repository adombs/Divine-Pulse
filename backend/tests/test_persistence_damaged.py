"""Stray and damaged files in the data folder (infrastructure/persistence.py): one bad file is skipped and logged, never
the reason a list comes back empty, and never overwritten, so it can still be recovered by hand."""

import logging

import pytest

from app.infrastructure import json_files
from app.infrastructure.persistence import BattleStore, RunStore
from helpers.saved_data import a_battle


@pytest.fixture(autouse=True)
def quiet_notices(monkeypatch):
    """The app's "could not read" notices go to the page; here they are only collected."""
    notices = []
    monkeypatch.setattr(json_files, "_notify", notices.append)
    return notices


def test_the_runs_list_skips_copies_and_damaged_runs_and_keeps_them(tmp_path, caplog):
    store = RunStore(tmp_path)
    good = store.create("Azure Moon")
    copy = tmp_path / f"{good.id} copy.json"  # Finder's copy
    copy.write_bytes((tmp_path / f"{good.id}.json").read_bytes())
    apple_double = tmp_path / f"._{good.id}.json"  # macOS metadata on a FAT or network drive
    apple_double.write_bytes(b"\x00\x05\x16\x07")
    broken = tmp_path / "silver-snow.json"
    broken.write_text("{broken", encoding="utf-8")
    with caplog.at_level(logging.ERROR):
        listed = RunStore(tmp_path).list()
    assert [r.id for r in listed] == [good.id]
    assert "silver-snow" in caplog.text
    assert broken.read_text(encoding="utf-8") == "{broken" and copy.exists() and apple_double.exists()


def test_deleted_runs_skip_a_damaged_entry_and_files_not_named_as_entries(tmp_path, caplog):
    store = RunStore(tmp_path)
    kept = store.delete(store.create("Verdant Wind").id)
    trash = tmp_path / "deleted"
    (trash / "crimson-flower-20261201-101010.json").write_text("{broken", encoding="utf-8")
    (trash / "notes.json").write_text("{}", encoding="utf-8")
    with caplog.at_level(logging.ERROR):
        deleted = store.deleted()
    assert [d.entry for d in deleted] == [kept]
    assert "crimson-flower" in caplog.text
    assert (trash / "crimson-flower-20261201-101010.json").read_text(encoding="utf-8") == "{broken"


def test_an_unreadable_battle_history_reads_as_empty_and_is_never_overwritten(tmp_path, caplog, quiet_notices):
    store = BattleStore(tmp_path)
    battle = a_battle(run_id="azure-moon")
    path = tmp_path / "azure-moon.json"
    path.write_text("[{broken", encoding="utf-8")  # and no backup to fall back on
    with caplog.at_level(logging.ERROR):
        assert store.list("azure-moon") == []
    assert "azure-moon" in caplog.text and quiet_notices  # the player is told the file was kept
    # Filing a new battle refuses rather than replacing the damaged history with just the new one.
    with pytest.raises(ValueError):
        store.add(battle)
    assert path.read_text(encoding="utf-8") == "[{broken"


def test_an_unreadable_discarded_file_reads_as_empty(tmp_path, caplog):
    store = BattleStore(tmp_path)
    (tmp_path / "azure-moon.discarded.json").write_text("{broken", encoding="utf-8")
    with caplog.at_level(logging.ERROR):
        assert store.discarded("azure-moon") == []
    assert "discarded" in caplog.text
