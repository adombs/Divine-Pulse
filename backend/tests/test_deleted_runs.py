from app.domain.battle import Battle
from app.infrastructure.persistence import BattleStore, NotFound, RunStore

import pytest


def _stores(tmp_path):
    runs = RunStore(tmp_path / "runs")
    runs.battles = BattleStore(tmp_path / "battles")
    return runs, runs.battles


def _delete(runs, battles, run_id):
    entry = runs.delete(run_id)
    battles.delete_run(run_id, entry)
    return entry


def _battle(run_id):
    return Battle(id="one", run_id=run_id, started_at="2026-01-01T00:00:00Z", map_name="Made-up Field", units=[])


def test_restore_brings_back_the_run_and_its_battles(tmp_path):
    runs, battles = _stores(tmp_path)
    run = runs.create("Test Route")
    battles.add(_battle(run.id))
    entry = _delete(runs, battles, run.id)
    assert battles.list(run.id) == []
    assert [(r.entry, r.name, r.battle_count) for r in runs.deleted()] == [(entry, "Test Route", 1)]

    restored = runs.restore_deleted(entry)

    assert (restored.id, restored.name) == (run.id, "Test Route")
    assert [b.id for b in battles.list(run.id)] == ["one"]
    assert runs.deleted() == []


def test_restore_keeps_when_the_run_was_last_played(tmp_path):
    runs, battles = _stores(tmp_path)
    old = runs.create("Older Route")
    newer = runs.create("Newer Route")
    before = [(r.id, r.updated_at) for r in runs.list()]
    entry = _delete(runs, battles, old.id)

    runs.restore_deleted(entry)

    assert before[0][0] == newer.id
    assert [(r.id, r.updated_at) for r in runs.list()] == before


def test_restore_never_replaces_a_run_with_the_same_name(tmp_path):
    runs, battles = _stores(tmp_path)
    first = runs.create("Test Route")
    battles.add(_battle(first.id))
    entry = _delete(runs, battles, first.id)
    second = runs.create("Test Route")

    restored = runs.restore_deleted(entry)

    assert (restored.id, restored.name) == ("test-route-2", "Test Route (2)")
    assert [b.run_id for b in battles.list(restored.id)] == [restored.id]
    assert battles.list(second.id) == []
    assert runs.get(second.id).name == "Test Route"


def test_deleting_twice_keeps_both_and_unknown_entries_are_refused(tmp_path):
    runs, battles = _stores(tmp_path)
    for _ in range(2):
        _delete(runs, battles, runs.create("Test Route").id)
    assert len({r.entry for r in runs.deleted()}) == 2
    for entry in ("missing-20260101-000000", "../test-route"):
        with pytest.raises(NotFound):
            runs.restore_deleted(entry)


def test_erase_removes_the_run_and_its_battles_for_good(tmp_path):
    runs, battles = _stores(tmp_path)
    run = runs.create("Test Route")
    battles.add(_battle(run.id))
    entry = _delete(runs, battles, run.id)
    kept = _delete(runs, battles, runs.create("Other Route").id)

    runs.erase_deleted(entry)

    assert [r.entry for r in runs.deleted()] == [kept]
    assert not (tmp_path / "battles" / "deleted" / entry).exists()
    with pytest.raises(NotFound):
        runs.restore_deleted(entry)
    for bad in (entry, "missing-20260101-000000", "../test-route"):
        with pytest.raises(NotFound):
            runs.erase_deleted(bad)
