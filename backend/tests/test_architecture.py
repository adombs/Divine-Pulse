"""Enforce dependency direction and exercise the checker with prohibited imports."""

from pathlib import Path

import pytest

from architecture import check, violations_for


def test_backend_layer_boundaries():
    assert check(Path(__file__).resolve().parents[1]) == []


@pytest.mark.parametrize(
    ("module", "source"),
    [
        ("app.domain.units", "from fastapi import Request"),
        ("app.domain.units", "from ..storage import RunStore"),
        ("app.application.operations", "from ..infrastructure.persistence import RunStore"),
        ("app.application.operations", "def hidden():\n    from app.config import SettingsStore"),
        ("app.infrastructure.persistence", "from ..interface.api import router"),
        ("app.interface.api", "from ..gamemem.fe3h import GameMemory"),
        ("app.domain.units", "contents = path.read_text('utf-8')"),
    ],
)
def test_prohibited_dependencies_are_detected(module, source):
    assert violations_for(source, module)


@pytest.mark.parametrize(
    "source",
    ["import sys\nWINDOWS = sys.platform == 'win32'", "import os\nif os.name == 'nt': pass",
     "import ctypes\nctypes.windll.user32.MessageBoxW(None, 'x', 'y', 0)"],
)
def test_os_checks_belong_to_the_platform_layer(source):
    from architecture import platform_checks

    assert platform_checks(source, "app.desktop")
    assert platform_checks(source, "app.infrastructure.save_backups")
    assert not platform_checks(source, "app.system.platform.windows")
    assert not platform_checks(source, "app.system.memory_windows")


def test_valid_inward_and_relative_imports_are_allowed():
    assert (
        violations_for(
            "from ..domain.units import Unit\nfrom .ports import RunRepository", "app.application.operations"
        )
        == []
    )
    assert (
        violations_for("from pydantic import BaseModel\nfrom .inventory import InventoryItem", "app.domain.units") == []
    )


# Backend files already past the limit, with the most lines each may have until it is split (#510). Lower a number
# when a file shrinks; take a file off the list once it is under the limit.
LARGE_FILES = {
    "app/application/battle_tracking.py": 1002,
    "app/infrastructure/polling.py": 1070,
}
MAX_LINES = 1000


def test_backend_files_stay_small():
    app = Path(__file__).resolve().parents[1] / "app"
    too_long = {}
    for path in app.rglob("*.py"):
        rel = path.relative_to(app.parent).as_posix()
        lines = len(path.read_text("utf-8").splitlines())
        if lines > LARGE_FILES.get(rel, MAX_LINES):
            too_long[rel] = lines
    assert too_long == {}, f"split these files (at most {MAX_LINES} lines each): {too_long}"
