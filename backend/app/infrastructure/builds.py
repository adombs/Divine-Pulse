"""The builds file in the data folder (builds.json)."""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from uuid import uuid4

from ..domain.builds import BUILD_NAME_LEN, BUILDS_MAX, Build, carried
from ..domain.units import UnitPlan
from .json_files import atomic_write_text, preserve_original, read_with_backup

log = logging.getLogger(__name__)


def _decode(text: str) -> list[Build]:
    saved = json.loads(text)
    if not isinstance(saved, dict) or not isinstance(saved.get("builds"), list):
        raise ValueError("There are no builds in it.")
    return [Build.model_validate(item) for item in saved["builds"]]


class BuildStore:
    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()

    def _read(self) -> list[Build]:
        return read_with_backup(self.path, _decode) if self.path.exists() else []

    def _read_to_change(self) -> list[Build]:
        """As `_read`, but a file nothing can be read from is set aside, so saving works again."""
        try:
            return self._read()
        except ValueError:
            kept = preserve_original(self.path, suffix=".broken.json")
            self.path.unlink()
            log.error("Kept the unreadable builds as %s.", kept)
            return []

    def _write(self, builds: list[Build]) -> None:
        contents = {"version": 1, "builds": [build.model_dump(mode="json") for build in builds]}
        atomic_write_text(self.path, json.dumps(contents, indent=2), backup=True)

    def list(self) -> list[Build]:
        """Every build, by name."""
        with self._lock:
            try:
                builds = self._read()
            except ValueError:
                return []
        return sorted(builds, key=lambda build: build.name.casefold())

    def put(self, name: str, plan: UnitPlan, build_id: str | None = None) -> Build | None:
        """Adds a build, or replaces the one with this id (bringing it back when it was deleted). None: the shelf is full."""
        build = Build(id=build_id or uuid4().hex, name=name, plan=carried(plan))
        with self._lock:
            builds = self._read_to_change()
            others = [b for b in builds if b.id != build.id]
            if len(others) >= BUILDS_MAX:
                return None
            self._write([*others, build])
        return build

    def delete(self, build_id: str) -> None:
        with self._lock:
            builds = self._read_to_change()
            left = [b for b in builds if b.id != build_id]
            if len(left) != len(builds):
                self._write(left)

    def restore(self, incoming: list[tuple[str, UnitPlan]]) -> list[Build]:
        """Adds a backup's builds beside the ones here, leaving out those already here; returns the added ones."""
        added: list[Build] = []
        with self._lock:
            builds = self._read_to_change()
            for name, plan in incoming:
                plan = carried(plan)
                if len(builds) >= BUILDS_MAX:
                    break
                if any(b.name.casefold() == name.casefold() and b.plan == plan for b in builds):
                    continue
                build = Build(id=uuid4().hex, name=_free_name(name, builds), plan=plan)
                builds.append(build)
                added.append(build)
            if added:
                self._write(builds)
        return added


def _free_name(name: str, builds: list[Build]) -> str:
    taken = {b.name.casefold() for b in builds}
    candidate, n = name, 1
    while candidate.casefold() in taken:
        ending = " (restored)" if n == 1 else f" (restored {n})"
        candidate, n = name[: BUILD_NAME_LEN - len(ending)] + ending, n + 1
    return candidate
