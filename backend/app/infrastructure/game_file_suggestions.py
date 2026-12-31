"""Where the player's prod.keys and Three Houses NSP files probably are, from the emulator they already use
(Settings > Game files, NSP files).

Only paths are found and returned: the keys file is never opened, copied or sent, and the emulators' folders and
configuration are only read. The import itself still takes whatever the player ends up choosing.

- prod.keys: the first that exists in an Eden user folder's `keys` folder or a Ryujinx data folder's `system` folder
  (where each OS keeps them: system/platform/).
- NSPs: the game folders listed in Eden's `qt-config.ini` (`Paths\\gamedirs\\N\\path`, searched deeper when that
  folder's `deep_scan` is on, and its external content folders, `Paths\\external_content_dirs\\N\\path`) and
  Ryujinx's `Config.json` (`game_dirs`), keeping files named with one of Three Houses' title IDs or its name. Each is
  sorted into the base game, the update or DLC. A folder's own subfolders are always looked in, as players often keep
  updates and DLC in one ("Updates & DLCs").
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Iterator, Mapping
from pathlib import Path

from ..gamefiles.dump import BASE_TITLE, DLC_TITLES
from ..system import platform

log = logging.getLogger(__name__)

UPDATE_TITLE = BASE_TITLE[:-3] + "800"
TITLE_ID = re.compile(r"0100[0-9A-Fa-f]{12}")
# A file name that names the game: "Fire Emblem Three Houses", "Fire Emblem_ Three Houses", "FE3H".
GAME_NAME = re.compile(r"three[\s._-]*houses|\bfe3h\b", re.IGNORECASE)
UPDATE_NAME = re.compile(r"\bupd(ate)?\b|\bv\d{5,}\b|\[v[1-9]\d*\]|1\.2\.0", re.IGNORECASE)
DLC_NAME = re.compile(r"\bdlc\b|cindered|expansion[\s._-]*pass|attire|auxiliary|uniform|support[\s._-]*items|additional",
                      re.IGNORECASE)
# Eden's own placeholders for its virtual SD card and NAND: not folders on this computer.
EDEN_VIRTUAL = frozenset({"SDMC", "UserNAND", "SysNAND"})
GAMEDIR = re.compile(r"^Paths\\(gamedirs|external_content_dirs)\\(\d+)\\(path|deep_scan)=(.*)$")
# How many levels of subfolders a game folder is searched (more when Eden deep-scans it), and how many entries one
# game folder may cost at most.
LEVELS = 1
DEEP_LEVELS = 3
MAX_ENTRIES = 5000
PART_ORDER = {"base": 0, "update": 1, "dlc": 2}


def nsp_part(name: str) -> str | None:
    """Which part of Three Houses an NSP file name is ("base", "update" or "dlc"), or None if it doesn't name the
    game. A title ID in the name decides; otherwise the game's name with words like "Update" or "DLC"."""
    titles = {match.upper() for match in TITLE_ID.findall(name)}
    if BASE_TITLE in titles:
        return "base"
    if UPDATE_TITLE in titles:
        return "update"
    if titles & DLC_TITLES.keys():
        return "dlc"
    if titles or not GAME_NAME.search(name):
        return None  # another game's title ID, or no sign of this game at all
    if DLC_NAME.search(name):
        return "dlc"
    if UPDATE_NAME.search(name):
        return "update"
    return "base"


def eden_game_dirs(config: Path) -> list[tuple[Path, bool]]:
    """The game folders (then the external content folders) in an Eden qt-config.ini, each with whether Eden searches
    it deeply. Eden's virtual folders (SDMC, UserNAND, SysNAND) are left out. Eden puts a value with a character such as
    & , or ' in it between quotes, which aren't part of the path."""
    try:
        text = config.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []
    paths: dict[tuple[bool, int], str] = {}
    deep: dict[tuple[bool, int], bool] = {}
    for line in text.splitlines():
        match = GAMEDIR.match(line.strip())
        if not match:
            continue
        index = (match.group(1) != "gamedirs", int(match.group(2)))
        key, value = match.group(3), match.group(4).replace('"', "").strip()
        if key == "path":
            paths[index] = value
        else:
            deep[index] = value.lower() == "true"
    return [(Path(value), deep.get(index, False)) for index, value in sorted(paths.items())
            if value and value not in EDEN_VIRTUAL]


def ryujinx_game_dirs(config: Path) -> list[tuple[Path, bool]]:
    """The game folders in a Ryujinx Config.json (Ryujinx searches each one deeply)."""
    try:
        data = json.loads(config.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return []
    folders = data.get("game_dirs") if isinstance(data, dict) else None
    if not isinstance(folders, list):
        return []
    return [(Path(folder), True) for folder in folders if isinstance(folder, str) and folder.strip()]


def _nsps(folder: Path, deep: bool) -> Iterator[Path]:
    """The .nsp files in a folder and its subfolders (LEVELS deep, DEEP_LEVELS when deep), skipping what can't be
    read."""
    levels = DEEP_LEVELS if deep else LEVELS
    seen = 0
    pending = [(folder, 0)]
    while pending:
        current, level = pending.pop(0)
        try:
            with os.scandir(current) as entries:
                for entry in entries:
                    seen += 1
                    if seen > MAX_ENTRIES:
                        log.info("Stopped looking for NSP files in %s after %d entries", folder, MAX_ENTRIES)
                        return
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            if level < levels and not entry.name.startswith("."):
                                pending.append((Path(entry.path), level + 1))
                        elif entry.name.lower().endswith(".nsp") and entry.is_file():
                            yield Path(entry.path)
                    except OSError:
                        continue
        except OSError:
            continue


def suggestions(env: Mapping[str, str] | None = None, home: Path | None = None) -> dict:
    """`{keys: {path, source} | None, nsps: [{path, part, source}]}`: the first prod.keys found and the Three Houses
    NSP files in the emulators' game folders, base game first, then the update, then DLC."""
    system = platform.current()
    edens = [(folder, "Eden") for folder in system.eden_user_dirs(env=env, home=home)]
    ryujinxes = [(folder, "Ryujinx") for folder in system.ryujinx_roots(env=env, home=home)]
    keys = None
    for folder, source in edens + ryujinxes:
        candidate = folder / ("keys" if source == "Eden" else "system") / "prod.keys"
        try:
            if candidate.is_file():
                keys = {"path": str(candidate), "source": source}
                break
        except OSError:
            continue
    game_dirs = [(path, deep, "Eden") for folder, _ in edens for path, deep in eden_game_dirs(folder / "config" / "qt-config.ini")]
    game_dirs += [(path, deep, "Ryujinx") for folder, _ in ryujinxes for path, deep in ryujinx_game_dirs(folder / "Config.json")]
    nsps: list[dict] = []
    found: set[str] = set()
    for path, deep, source in game_dirs:
        for nsp in _nsps(path, deep):
            part = nsp_part(nsp.name)
            key = os.path.normcase(str(nsp))
            if part is None or key in found:
                continue
            found.add(key)
            nsps.append({"path": str(nsp), "part": part, "source": source})
    nsps.sort(key=lambda item: (PART_ORDER[item["part"]], item["path"].lower()))
    return {"keys": keys, "nsps": nsps}
