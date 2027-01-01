"""Operating-system and one-shot memory adapters used by application operations."""

from __future__ import annotations

import getpass
from collections.abc import Callable
from pathlib import Path

from .. import system
from ..gamemem.fe3h import GameMemory, GameMemoryError, decode_roster
from ..gamemem.readers import emulators_for
from ..storage import NotFound, RunStore
from .awakening_tracking import army, new_memory
from .settings import SettingsStore


class MemoryCheck:
    def __init__(self, settings: SettingsStore, runs: RunStore | None = None, awakening: Callable = new_memory):
        self.settings = settings
        self.runs = runs
        self.awakening = awakening

    def _game(self) -> str:
        """The active run's game; "fe3h" without one."""
        run_id = self.settings.get().active_run_id
        if self.runs is None or not run_id:
            return "fe3h"
        try:
            return self.runs.get(run_id).game
        except (NotFound, OSError, ValueError, TypeError):
            return "fe3h"

    def _check_awakening(self) -> dict:
        memory = self.awakening()
        try:
            count = len(army(memory.read()))
            where = memory.emulator.name if memory.emulator else "the emulator"
            return {
                "ok": True,
                "message": f"Connected to Fire Emblem Awakening in {where}: {count} unit{'s' if count != 1 else ''} in your army.",
            }
        except GameMemoryError as exc:
            return {"ok": False, "message": str(exc)}
        except OSError as exc:
            return {"ok": False, "message": f"Can't read game memory: {exc}"}
        finally:
            memory.close()

    def check(self) -> dict:
        if self._game() == "fea":
            return self._check_awakening()
        memory = GameMemory(emulators_for(self.settings.get().memory_reader))
        try:
            snapshot = memory.read(battle=False)
            count = len(decode_roster(snapshot.roster))
            where = memory.emulator.name if memory.emulator else "the emulator"
            return {
                "ok": True,
                "message": f"Connected to FE3H {memory.version.name} in {where}: {count} unit{'s' if count != 1 else ''} in your army.",
            }
        except GameMemoryError as exc:
            return {"ok": False, "message": str(exc)}
        except OSError as exc:
            return {"ok": False, "message": f"Can't read game memory: {exc}"}
        finally:
            memory.close()


class SystemAdapter:
    """The operating system's services for the application layer (system/platform/ picks the OS's)."""

    platform: str = system.platform.current().ID

    @staticmethod
    def open_folder(folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        system.open_folder(folder)

    @staticmethod
    def home_folder() -> str:
        try:
            return str(Path.home())
        except RuntimeError:
            return ""

    @staticmethod
    def user_name() -> str:
        try:
            return getpass.getuser()
        except (OSError, KeyError, ImportError):
            return ""

    @staticmethod
    def text_lines(path: Path) -> list[str]:
        try:
            return path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return []
