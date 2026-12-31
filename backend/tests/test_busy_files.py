"""A file another program has open for a moment: saving waits for it, and reading doesn't take it for a damaged one."""

import json
import os

import pytest

from app.infrastructure import json_files
from app.infrastructure import launch_with_game as lwg
from app.system import files


@pytest.fixture(autouse=True)
def waits(monkeypatch):
    """The waits asked for, without waiting."""
    asked = []
    monkeypatch.setattr(files.time, "sleep", asked.append)
    return asked


def busy(real, times):
    """`real`, denied the first `times` calls."""
    left = [times]

    def call(*args, **kwargs):
        if left[0]:
            left[0] -= 1
            raise PermissionError(13, "Permission denied")
        return real(*args, **kwargs)

    return call


def test_a_save_waits_for_a_busy_file(tmp_path, monkeypatch, waits):
    path = tmp_path / "run.json"
    json_files.atomic_write_text(path, '{"value": 1}')
    monkeypatch.setattr(json_files.os, "replace", busy(os.replace, 3))
    json_files.atomic_write_text(path, '{"value": 2}')
    assert json.loads(path.read_text("utf-8")) == {"value": 2}
    assert len(waits) == 3
    assert [p.name for p in tmp_path.iterdir()] == ["run.json"]  # no temporary file left behind


def test_a_file_that_stays_denied_still_fails(tmp_path, monkeypatch, waits):
    path = tmp_path / "run.json"
    json_files.atomic_write_text(path, '{"value": 1}')
    monkeypatch.setattr(json_files.os, "replace", busy(os.replace, 1000))
    with pytest.raises(PermissionError):
        json_files.atomic_write_text(path, '{"value": 2}')
    assert json.loads(path.read_text("utf-8")) == {"value": 1}
    assert tuple(waits) == files.BUSY_WAITS_S
    assert [p.name for p in tmp_path.iterdir()] == ["run.json"]


def test_other_errors_are_not_retried(waits):
    def full():
        raise OSError("disk full")

    with pytest.raises(OSError, match="disk full"):
        files.when_free(full)
    assert not waits


def test_a_busy_file_is_read_itself_not_its_older_backup(tmp_path, monkeypatch):
    path = tmp_path / "run.json"
    notices = []
    monkeypatch.setattr(json_files, "_notify", notices.append)
    json_files.atomic_write_text(path, '{"value": 1}', backup=True)
    json_files.atomic_write_text(path, '{"value": 2}', backup=True)
    monkeypatch.setattr(type(path), "read_text", busy(type(path).read_text, 2))
    assert json_files.read_with_backup(path, json.loads) == {"value": 2}
    assert not notices


def test_the_watcher_stays_on_while_the_settings_are_being_saved(tmp_path, monkeypatch):
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({"launch_with_game": True}), "utf-8")
    monkeypatch.setattr(type(path), "read_text", busy(type(path).read_text, 2))
    assert lwg.enabled_in(path)
