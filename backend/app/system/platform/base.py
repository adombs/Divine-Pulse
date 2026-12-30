"""What every platform module (windows.py, macos.py, linux.py) provides, and the parts they share.

A platform module is a plain module with the names in `Platform`; `app.system.platform.current()` picks the one for
this computer. Each module imports its OS's libraries (ctypes.windll, libproc, AppKit, pywebview) only inside the
functions that use them, so every module can be imported, and its pure parts tested, on any OS.
"""

from __future__ import annotations

import logging
import os
import subprocess
import threading
import time
from collections.abc import Callable, Mapping
from pathlib import Path, PurePosixPath
from types import ModuleType
from typing import Literal, Protocol

Answer = Literal["yes", "no", "cancel"]

log = logging.getLogger(__name__)


class NotSupported(OSError):
    """Something this computer can't do (Linux: ask a question without zenity, kdialog or Qt)."""


class Platform(Protocol):
    """The interface of a platform module. Paths take `env` and `home` so they can be checked for any OS anywhere."""

    ID: str  # "windows", "macos", "linux": what /api/about reports
    NAME: str  # "Windows", "macOS", "Linux": for messages and the log

    # Texts that differ by platform.
    MEMORY_ACCESS_HELP: str  # why reading {emulator}'s memory was refused, and what to do
    WEBVIEW_MISSING: str  # the window can't open: the web view isn't there
    NSTOOL_NAME: str
    NSTOOL_MISSING: str  # NSTool wasn't found (bundled on Windows, the user's download elsewhere)

    # Behaviour flags.
    PORT_CHECK_REUSES_ADDRESS: bool  # SO_REUSEADDR in the free-port check (not on Windows, where it'd share a port)
    HIDDEN_CONSOLE_FLAGS: int  # creationflags for a console tool run without a console window

    def data_dir(self, app_name: str, env: Mapping[str, str] | None = None, home: Path | None = None) -> Path:
        """The per-user folder for the app's data (also where its log is)."""

    def eden_user_dirs(self, env: Mapping[str, str] | None = None, home: Path | None = None) -> list[Path]:
        """Where Eden keeps its user folder (nand/user/save/...)."""

    def ryujinx_roots(self, env: Mapping[str, str] | None = None, home: Path | None = None) -> list[Path]:
        """Where Ryujinx and its forks keep their data."""

    def nstool_candidates(self, home: Path | None = None) -> list[Path]:
        """Where else to look for NSTool, after the bundled and vendored copies."""

    def check_nstool(self, tool: Path, download: str) -> None:
        """Raise ValueError, saying how to fix it, when NSTool can't run."""

    def folder_name_problem(self, parts: tuple[str, ...]) -> str | None:
        """Why these path parts can't name a new folder here (Windows' reserved names), or None."""

    def runs_program(self, executable: str) -> bool:
        """Whether a program with this executable name (lower case) can run, and its game be read, on this computer."""

    def webview_caches(self, data_dir: Path, home: Path | None = None) -> list[Path]:
        """The web view's caches, cleared when a new version is installed (its page storage is kept)."""

    def child_env(self) -> dict[str, str] | None:
        """The environment for another program started from here, or None to pass on this one's as it is."""

    def trusted_roots(self) -> str | None:
        """PEM certificates to trust when Python has none of its own, or None."""

    def open_folder(self, path: Path) -> None:
        """Open a folder in the file manager. Raises OSError if it can't."""

    def error_box(self, message: str, title: str = "Divine Pulse") -> None:
        """Tell the user about an error that stops the app. Never raises."""

    def ask(self, message: str, title: str) -> Answer:
        """A Yes / No / Cancel question. Raises NotSupported where there's no way to ask."""

    def wait_for_exit(self, pid: int, timeout_s: float) -> bool:
        """Wait for a process to end. True once it's gone (or was already)."""

    def memory(self) -> ModuleType:
        """The process-memory module: find_processes, process_paths and Process (see app.system.memory)."""

    def window(self) -> WindowBehaviour:
        """How the desktop window behaves here (see WindowBehaviour)."""

    def game_watch(self) -> GameWatch | None:
        """What Launch with Game needs from the OS, or None where it isn't supported."""


def launch(command: list[str], env: Mapping[str, str] | None = None) -> None:
    """Start a program and don't wait for it."""
    try:
        subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    except FileNotFoundError as exc:
        raise OSError(f"{command[0]} isn't available on this computer.") from exc


def wait_by_polling(pid: int, timeout_s: float, ended: Callable[[int], bool]) -> bool:
    """Wait for a process to end, checking every 50 ms with `ended`."""
    deadline = time.monotonic() + timeout_s
    while not ended(pid):
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.05)
    return True


def signal_says_gone(pid: int) -> bool | None:
    """True when no process has this pid, False when one does (even another user's), None when it's ours: then only
    the OS can tell whether it has ended and waits for its parent to collect it (a zombie)."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    except PermissionError:
        return False
    return None


def check_executable(tool: Path, download: str, blocked: str | None = None, env: Mapping[str, str] | None = None) -> None:
    """For macOS and Linux: raise ValueError when `tool` isn't executable or can't start. `blocked` is the message
    for a tool killed by a signal on its first run (macOS's Gatekeeper does that to an unapproved download)."""
    if not os.access(tool, os.X_OK):
        raise ValueError(f"NSTool ({tool}) isn't executable. Download it again from {download} and unzip it.")
    try:
        result = subprocess.run([str(tool)], capture_output=True, timeout=30, env=env)
    except OSError as exc:
        raise ValueError(f"NSTool ({tool}) couldn't start: {exc}. Download it again from {download}.") from exc
    except subprocess.TimeoutExpired:
        return  # it runs
    if result.returncode < 0:
        raise ValueError(blocked.format(path=tool) if blocked else
                         f"NSTool ({tool}) was stopped as it started (signal {-result.returncode}).")


def env_dir(env: Mapping[str, str], name: str, default: Path) -> Path:
    """An XDG-style folder: the variable when it's set to an absolute path, else the default."""
    value = env.get(name, "")
    return Path(value) if value and PurePosixPath(value).is_absolute() else default


class GameWatch(Protocol):
    """Launch with Game's OS services: one hidden watcher per user session, started at sign-in."""

    def claim(self) -> Callable[[float], bool] | None:
        """Become the watcher: returns `wait(s)`, which sleeps up to `s` seconds and is True once asked to stop, or
        None when another watcher already runs. The claim lasts until this process ends."""

    def release(self) -> None:
        """End this process's claim."""

    def running(self) -> bool:
        """Whether a watcher runs in this session."""

    def stop(self) -> None:
        """Ask the running watcher to stop now. Doesn't wait for it."""

    def set_autostart(self, command: list[str] | None) -> None:
        """Run `command` when the user signs in, or (None) stop doing so. Raises OSError if it can't."""

    def spawn(self, command: list[str], cwd: Path | None = None) -> None:
        """Start a program hidden and on its own, not ended with this one."""


# How long to wait, after the window's loop has ended, for pywebview's threads to finish (see WindowBehaviour.closed).
CLOSED_WAIT_S = 3.0


def page_threads() -> list[threading.Thread]:
    """pywebview's threads still at work: one per page load (generate_js_object, which runs the page's bridge script),
    one per call from the page and per window event handler. Each asks the window's UI thread to run script or answer
    it, which works only while the window is open. None is a daemon (every thread of the app's own is), so one left
    waiting keeps the program from ending."""
    current = threading.current_thread()
    return [t for t in threading.enumerate()
            if not t.daemon and t is not threading.main_thread() and t is not current and t.is_alive()]


def settle_page_threads(timeout_s: float, release: Callable[[], None] | None = None) -> list[threading.Thread]:
    """Wait up to `timeout_s` for pywebview's threads (page_threads) to finish, calling `release` meanwhile to free
    any that wait on a window that has gone. The threads still left (none once they have all finished)."""
    deadline = time.monotonic() + timeout_s
    while True:
        left = page_threads()
        if not left or time.monotonic() >= deadline:
            return left
        if release is not None:
            release()
        time.sleep(0.02)


class WindowBehaviour:
    """The desktop window's platform-specific parts, used by app.desktop.DesktopApp. This base is plain pywebview
    (what Linux uses): its own bounds for the saved place, its own fullscreen. windows.py and macos.py refine it."""

    gui: str | None = None  # pywebview's renderer, None for its default
    # End the process without Python's own shutdown once the app has finished (see app.__main__). True where a GUI
    # runtime can still call into Python as the interpreter finalises: pythonnet's WinForms on Windows.
    end_without_finalising: bool = False

    def available(self) -> bool:
        """Whether the web view can be used. Raises or returns False when it can't."""
        import webview  # noqa: F401

        return True

    def saved_place(self, saved: dict) -> dict:
        """The part of the saved place to open the window at."""
        return saved

    def on_screen(self, x: int, y: int) -> bool:
        """Whether a window at x, y would be visible (the window manager keeps it on screen otherwise)."""
        return True

    def before_show(self, window, place: dict | None) -> None:
        """pywebview's before_show: the window is built but not on screen. `place` is a saved place to put it at,
        as current_place made it (one with "physical": True), or None."""

    def current_place(self, window, previous: dict, min_size: tuple[int, int]) -> dict | None:
        """The place to save from the window now, or None to keep the saved one."""
        # A minimized window can report a placeholder position (Windows: -32000, -32000, 160×28).
        if window.x <= -30000 or window.width < min_size[0] // 2:
            return None
        return {"x": window.x, "y": window.y, "width": window.width, "height": window.height, "maximized": False}

    def native_fullscreen(self, window, want: bool) -> bool:
        """Enter or leave the OS's own full screen, if the platform uses it instead of pywebview's toggle. True when
        it did (macOS), False to use pywebview's toggle_fullscreen."""
        return False

    def restore_place(self, window, place: dict) -> None:
        """After leaving pywebview's fullscreen: go back to the saved windowed place."""
        if place.get("maximized"):
            window.maximize()

    def closed(self, window) -> bool:
        """After the window has closed and pywebview's loop has ended, on the main thread: nothing it started may keep
        the program running. Waits for pywebview's threads to finish while Python can still handle what they do (one
        left calling into the gone UI thread as the interpreter shuts down crashed it on Windows). True once none is
        left."""
        left = settle_page_threads(CLOSED_WAIT_S)
        if left:
            log.warning("Still running after the window closed: %s", ", ".join(t.name for t in left))
        return not left

    def focus(self, window) -> None:
        """Bring the window to the front (a second launch asks for it)."""
        window.show()
        # Nudge it to the front: Windows won't always let a background process steal focus.
        window.on_top = True
        window.on_top = False
