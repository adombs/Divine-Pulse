"""Sizes of the data folder's parts, for Settings → Storage. It only reads sizes; it never opens or removes a file.
The game's own save folder isn't measured: only the backups Divine Pulse made of it."""

from __future__ import annotations

import os
from collections.abc import Callable
from pathlib import Path

from ..domain.storage import RunStorage, StoragePart, StorageReport
from .paths import GAME_ASSETS_DIR


def _folder_size(folder: Path) -> tuple[int, int]:
    """Everything under a folder. A listing already carries each file's size on Windows, so an import's thousands of
    files are measured in a moment; a file that goes away meanwhile is left out, not the rest of the folder."""
    total = files = 0
    waiting: list[str | Path] = [folder]
    while waiting:
        try:
            with os.scandir(waiting.pop()) as entries:
                for entry in entries:
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            waiting.append(entry.path)
                        elif entry.is_file():
                            total += entry.stat().st_size
                            files += 1
                    except OSError:
                        continue
        except OSError:
            continue
    return total, files


def _size(paths: list[Path]) -> tuple[int, int]:
    total = files = 0
    for path in paths:
        try:
            if path.is_file():
                total += path.stat().st_size
                files += 1
            elif path.is_dir():
                size, count = _folder_size(path)
                total += size
                files += count
        except OSError:
            continue
    return total, files


def _run_files(folder: Path, run_id: str) -> list[Path]:
    return [p for p in (folder / f"{run_id}.json", folder / f"{run_id}.json.bak") if p.exists()]


class DataFolderMeter:
    def __init__(self, data_dir: Path, game_assets: Callable[[], Path] = lambda: GAME_ASSETS_DIR):
        self.data_dir = data_dir
        self.game_assets = game_assets

    def measure(self, runs: list[tuple[str, str]]) -> StorageReport:
        d = self.data_dir
        battles_dir, runs_dir = d / "battles", d / "runs"
        per_run: list[RunStorage] = []
        for run_id, name in runs:
            battle_files = [p for p in battles_dir.glob(f"{run_id}.*") if not p.name.startswith(f"{run_id}.discarded.")]
            # Only this run's: another run's ID can start with this one's ("vw" and "vw-2"), but not with "<id>.".
            set_aside = list(battles_dir.glob(f"{run_id}.discarded.*"))
            per_run.append(RunStorage(
                run_id=run_id, name=name,
                run_bytes=_size(_run_files(runs_dir, run_id))[0],
                battles_bytes=_size(battle_files)[0],
                set_aside_bytes=_size(set_aside)[0],
            ))

        def part(id: str, label: str, paths: list[Path], note: str = "") -> StoragePart:
            size, files = _size(paths)
            return StoragePart(id=id, label=label, bytes=size, files=files, note=note)

        live_runs = [p for p in runs_dir.glob("*") if p.is_file()] if runs_dir.is_dir() else []
        live_battles = [p for p in battles_dir.glob("*") if p.is_file() and ".discarded." not in p.name] if battles_dir.is_dir() else []
        set_aside_all = [p for p in battles_dir.glob("*.discarded.*") if p.is_file()] if battles_dir.is_dir() else []
        assets = self.game_assets()
        parts = [
            part("runs", "Runs", live_runs, "Each run's roster, plans and ruleset."),
            part("battles", "Recorded battles", live_battles, "Every battle's log, map and replay."),
            part("set-aside", "Set-aside battles", set_aside_all, "Copies set aside as duplicates or deleted, for Undo."),
            part("deleted-runs", "Deleted runs", [runs_dir / "deleted", battles_dir / "deleted"], "Runs in Deleted runs, with their battles."),
            part("save-backups", "Game save backups", [d / "save-backups"], "Snapshots of your game saves. Your game's own saves aren't counted."),
            part("recordings", "Battle recordings", [d / "battle-recordings"], "Raw readings of recent battles, for bug reports."),
            part("game-files", "Imported game files", [assets], "Portraits, maps and data from your own game dump."),
            part("logs", "Logs", sorted(d.glob("*.log*")), "The tracker's log."),
            part("window", "Window cache", [d / "webview"], "The desktop window's own cache."),
        ]
        known = {p.resolve() for p in [*live_runs, *live_battles, *set_aside_all, *d.glob("*.log*")]} | {
            (x).resolve() for x in (runs_dir, battles_dir, d / "save-backups", d / "battle-recordings", assets, d / "webview")
        }
        other = [p for p in d.glob("*") if p.resolve() not in known] if d.is_dir() else []
        parts.append(part("other", "Settings and other files", other))
        total = sum(p.bytes for p in parts)
        shown = [p for p in parts if p.bytes or p.id in {"runs", "battles"}]
        return StorageReport(folder=str(d), total=total, parts=shown, runs=per_run)
