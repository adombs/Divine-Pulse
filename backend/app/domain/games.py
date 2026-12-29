"""The Fire Emblem games Divine Pulse knows, the emulators each runs on, and how a running one is recognised."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

Console = Literal["switch", "3ds"]
CONSOLE_NAMES: dict[str, str] = {"switch": "Nintendo Switch", "3ds": "Nintendo 3DS"}
# How far each game is supported: "full" (roster, battles, everything), "roster" (the roster is read live; battles
# not yet), "detect" (found running, nothing read yet).
Support = Literal["full", "roster", "detect"]
# A game's id, as runs record it; GAMES below lists each one.
GameId = Literal["fe3h", "fea"]


@dataclass(frozen=True)
class Game:
    id: GameId
    name: str
    console: Console
    support: Support
    # Words that name the game in an emulator's window title, compared without case, accents or punctuation.
    title_names: tuple[str, ...]


GAMES: tuple[Game, ...] = (
    Game("fe3h", "Fire Emblem: Three Houses", "switch", "full",
         ("fire emblem three houses", "fire emblem trois maisons", "fire emblem tres casas", "fire emblem tre case",
          "風花雪月", "风花雪月")),
    Game("fea", "Fire Emblem Awakening", "3ds", "roster",
         ("fire emblem awakening", "ファイアーエムブレム 覚醒", "fire emblem 覚醒")),
)
GAMES_BY_ID: dict[str, Game] = {g.id: g for g in GAMES}


@dataclass(frozen=True)
class EmulatorProgram:
    """An emulator (or a native port) the app looks for among the running programs."""

    name: str
    console: Console
    # Executable names (lower case): Windows' with .exe, macOS's and Linux's without.
    executables: frozenset[str]
    # The game it can only run, for a native port; None for an emulator.
    game: str | None = None


def _exes(*names: str) -> frozenset[str]:
    return frozenset(n for name in names for n in (name, f"{name}.exe"))


# Citra and its forks: the same memory layout under other names. PabloMK7's Citra keeps citra-qt's name.
CITRA_FAMILY: tuple[EmulatorProgram, ...] = (
    EmulatorProgram("Citra", "3ds", _exes("citra-qt", "citra")),
    EmulatorProgram("Azahar", "3ds", _exes("azahar", "azahar-qt")),
    EmulatorProgram("Lime3DS", "3ds", _exes("lime3ds", "lime3ds-gui", "lime3ds-qt", "lime-qt", "lime")),
    EmulatorProgram("Mandarine", "3ds", _exes("mandarine", "mandarine-qt")),
    EmulatorProgram("Borked3DS", "3ds", _exes("borked3ds", "borked3ds-qt")),
)


def _plain(text: str) -> str:
    """Lower case, no accents, punctuation as spaces, single spaces: "Fire Emblem™: Three Houses" → "fire emblem
    three houses"."""
    text = unicodedata.normalize("NFKD", re.sub("[™®©]", " ", text).casefold())
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^\w]+", " ", text).split())


def game_in_title(title: str, console: Console | None = None) -> Game | None:
    """The game a window title names (an emulator shows the open game's name in it), or None. Only games for
    `console` are considered when it is given."""
    plain = _plain(title)
    for game in GAMES:
        if console is not None and game.console != console:
            continue
        if any(_plain(name) in plain for name in game.title_names):
            return game
    return None


def program_name(path: str) -> str:
    """The executable name (lower case) at the end of a path, with either kind of slash."""
    return re.split(r"[\\/]", path.strip())[-1].lower()


def program_stem(path: str) -> str:
    """The executable's name at the end of a path, case kept and extension dropped, with either kind of slash."""
    name = re.split(r"[\\/]", path.strip())[-1]
    stem, dot, _ = name.rpartition(".")
    return stem if dot and stem else name


def same_path(a: str, b: str) -> bool:
    """Whether two executable paths name the same file, ignoring case and the kind of slash."""
    def norm(p: str) -> str:
        return re.sub(r"[\\/]+", "/", p.strip()).rstrip("/").casefold()
    return norm(a) == norm(b)


@dataclass(frozen=True)
class RunningProgram:
    """An emulator or native port found running, and the game open in it when its window says."""

    name: str
    console: Console | None
    pid: int
    path: str | None
    game: str | None
    # The window title the game was read from ("" when there is none).
    title: str = ""
    # Found through an emulator path the player added, rather than by a name the app knows.
    added: bool = False
