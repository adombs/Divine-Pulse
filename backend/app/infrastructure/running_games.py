"""Find the emulators and native ports running now, and the Fire Emblem game open in each."""

from __future__ import annotations

import os
from collections.abc import Iterable
from pathlib import Path
from types import ModuleType
from typing import Any

from ..domain.games import (
    CITRA_FAMILY,
    CONSOLE_NAMES,
    GAMES,
    EmulatorProgram,
    RunningProgram,
    game_in_title,
    program_name,
    same_path,
)
from ..gamemem.readers import ALL_EMULATORS
from ..gamemem.recomp import RECOMP_EMULATORS
from ..system import memory as system_memory


def known_programs() -> tuple[EmulatorProgram, ...]:
    """Every program the app knows by name: the Switch emulators it reads Three Houses from, and the 3DS ones."""
    switch = tuple(
        EmulatorProgram(e.name, "switch", e.executables, "fe3h" if e in RECOMP_EMULATORS else None) for e in ALL_EMULATORS
    )
    return (*switch, *CITRA_FAMILY)


class ProcessGameDetector:
    """Looks through the running programs (read-only: names, paths and window titles)."""

    def __init__(self, memory: ModuleType | Any = system_memory, programs: Iterable[EmulatorProgram] | None = None):
        self.memory = memory
        self.programs = tuple(programs) if programs is not None else known_programs()

    def running(self, added_paths: Iterable[str] = ()) -> list[RunningProgram]:
        added = [p.strip() for p in added_paths if p and p.strip()]
        by_exe = {exe: program for program in self.programs for exe in program.executables}
        added_names = {program_name(p) for p in added}
        found: list[RunningProgram] = []
        for pid, exe in sorted(self.memory.find_processes(set(by_exe) | added_names)):
            path = self.memory.process_path(pid)
            program = by_exe.get(exe)
            is_added = exe in added_names and (path is None or any(same_path(path, p) for p in added)
                                               or program is None)
            if program is None and not is_added:
                continue
            titles = self.memory.window_titles(pid)
            console = program.console if program is not None else None
            game_id, title = (program.game, "") if program is not None and program.game else (None, "")
            if game_id is None:
                for t in titles:
                    if (game := game_in_title(t, console)) is not None:
                        game_id, title = game.id, t
                        console = console or game.console
                        break
            name = program.name if program is not None else Path(path or exe).stem
            found.append(RunningProgram(name, console, pid, path, game_id, title or (titles[0] if titles else ""),
                                        is_added))
        return found


class RunningGames:
    """GameDetection for the application layer."""

    def __init__(self, detector: ProcessGameDetector | None = None):
        self.detector = detector or ProcessGameDetector()

    def overview(self, added_paths: list[str]) -> dict[str, Any]:
        return game_overview(self.detector, added_paths)


def game_overview(detector: ProcessGameDetector, added_paths: Iterable[str]) -> dict[str, Any]:
    """What the Settings page's Games and emulators section shows."""
    added = [p for p in added_paths if p and p.strip()]
    return {
        "games": [
            {"id": g.id, "name": g.name, "console": g.console, "console_name": CONSOLE_NAMES[g.console],
             "support": g.support}
            for g in GAMES
        ],
        "running": [
            {"name": r.name, "console": r.console, "console_name": CONSOLE_NAMES.get(r.console or "", None),
             "pid": r.pid, "path": r.path, "game": r.game, "title": r.title, "added": r.added}
            for r in detector.running(added)
        ],
        "paths": [{"path": p, "exists": os.path.isfile(p), "program": program_name(p)} for p in added],
        "emulators": [
            {"name": p.name, "console": p.console, "console_name": CONSOLE_NAMES[p.console]}
            for p in detector.programs if p.game is None
        ],
    }
