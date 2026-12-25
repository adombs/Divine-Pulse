"""Launch the Divine Pulse desktop window (Windows, macOS; what differs is in system/platform/)."""

from __future__ import annotations

import json
import logging
import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

import uvicorn

from logging.handlers import RotatingFileHandler

from . import __version__
from .config import DATA_DIR, FROZEN, SettingsStore
from .domain.settings import DEFAULT_PORT
from .infrastructure.companion import Companion, lan_address
from .infrastructure.installation import NO, YES
from .system import error_box, platform, wait_for_exit

HOST = "127.0.0.1"
log = logging.getLogger("app")


def _already_running(url: str) -> bool:
    """This tracker, with this data folder, is serving `url`. Another copy of it with another data folder (a developer's
    demo server, say) is just another program on the port."""
    try:
        with urllib.request.urlopen(f"{url}/api/health", timeout=1) as r:
            if json.load(r).get("app") != "divine-pulse":
                return False
        with urllib.request.urlopen(f"{url}/api/about", timeout=1) as r:
            return Path(json.load(r).get("data_dir", "")).resolve() == DATA_DIR.resolve()
    except Exception:
        return False


def _focus_running_instance(url: str) -> None:
    """Ask the running tracker to show its window."""
    try:
        req = urllib.request.Request(f"{url}/api/window/show", method="POST")
        with urllib.request.urlopen(req, timeout=3):
            return
    except OSError:
        log.warning("Could not focus the running window", exc_info=True)


def _saved_port() -> int:
    """The port in the saved settings, read without SettingsStore: that would write to a data folder about to go."""
    try:
        return int(json.loads((DATA_DIR / "settings.json").read_text("utf-8"))["port"])
    except (OSError, ValueError, KeyError, TypeError):
        return DEFAULT_PORT


def quit_running(timeout_s: float = 20.0) -> int:
    """The uninstaller's step: close the tracker using this data folder and wait until its process has gone, so its
    files can be deleted. 0 when none is left running, 1 when one wouldn't close."""
    url = f"http://{HOST}:{_saved_port()}"
    if not _already_running(url):
        return 0
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{url}/api/quit", method="POST"), timeout=3) as r:
            pid = json.load(r)["pid"]
    except (OSError, ValueError, KeyError):
        return 1
    return 0 if wait_for_exit(pid, timeout_s) else 1


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if platform.current().PORT_CHECK_REUSES_ADDRESS:
            # As the server binds (uvicorn sets it too): a port this app let go a moment ago, still in TIME_WAIT, is
            # free, so quitting and opening again keeps the same port. A program listening on it still makes the
            # bind fail. (On Windows the option would let a bind take a port another program is listening on.)
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((HOST, port))
            return True
        except OSError:
            return False


def _listen(host: str, port: int) -> socket.socket:
    """A listening socket for the server, set up as uvicorn sets up its own."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if platform.current().PORT_CHECK_REUSES_ADDRESS:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((host, port))
    except OSError:
        sock.close()
        raise
    sock.set_inheritable(True)
    return sock


def _companion_sockets(companion: Companion, port: int) -> list[socket.socket] | None:
    """With Phone companion on: a loopback socket and one on the PC's local network address, for the one server. None
    (loopback only, as usual) when the setting is off or the network side can't listen; then `companion.error` says
    why, for the Settings row."""
    if not companion.enabled:
        return None
    address = lan_address()
    if address is None:
        companion.error = "This PC isn't on a local network."
        return None
    try:
        lan = _listen(address, port)
    except OSError as exc:
        companion.error = f"Couldn't listen on {address}:{port} ({exc.strerror or exc})."
        return None
    try:
        local = _listen(HOST, port)
    except OSError as exc:
        lan.close()
        companion.error = f"Couldn't listen on port {port} ({exc.strerror or exc})."
        return None
    companion.address, companion.port = address, port
    log.info("Phone companion listening on http://%s:%d", address, port)
    return [local, lan]


def _any_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


def _setup_choice(message: str) -> int:
    """A setup question (prepare_installation), asked with the platform's own dialog."""
    answer = platform.current().ask(message, "Divine Pulse setup")
    return {"yes": YES, "no": NO}.get(answer, 0)


def main() -> None:
    if "--check-desktop" in sys.argv[1:]:
        from .desktop import check_desktop

        sys.exit(0 if check_desktop() else 1)
    if "--quit" in sys.argv[1:]:
        sys.exit(quit_running())
    if "--watch-game" in sys.argv[1:]:
        from .infrastructure.launch_with_game import run_watcher

        # No logging setup: the watcher must not share tracker.log with the app it opens.
        sys.exit(run_watcher(DATA_DIR / "settings.json", lambda: _already_running(f"http://{HOST}:{_saved_port()}")))
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        error_box(f"Divine Pulse can't create its data folder:\n{DATA_DIR}\n\n{exc}")
        return
    settings = SettingsStore()
    url = f"http://{HOST}:{settings.get().port}"
    if _already_running(url):
        _focus_running_instance(url)
        return

    from . import desktop

    if not desktop.available():
        error_box(platform.current().WEBVIEW_MISSING)
        return

    if FROZEN:
        from .infrastructure.installation import prepare_installation
        from .infrastructure.paths import GAME_ASSETS_DIR

        try:
            if not prepare_installation(settings, GAME_ASSETS_DIR, __version__, _setup_choice):
                return
        except OSError as exc:
            error_box(f"Divine Pulse couldn't finish setup.\n\n{exc}")
            return
    # Rotating, so the log can't grow without bound on a PC that runs the tracker for months.
    handlers: list[logging.Handler] = [RotatingFileHandler(DATA_DIR / "tracker.log", maxBytes=2_000_000, backupCount=2, encoding="utf-8")]
    if sys.stderr:  # pythonw has none
        handlers.append(logging.StreamHandler(sys.stderr))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s", handlers=handlers)

    log.info("Divine Pulse %s starting (%s, %s); data folder: %s", __version__, "packaged" if FROZEN else "from source",
             platform.current().NAME, DATA_DIR)
    url = f"http://{HOST}:{settings.get().port}"
    if not _port_free(settings.get().port):
        # Another program has the port: move to a free one and remember it.
        port = _any_free_port()
        log.warning("Port %d is in use by another program; using port %d instead.", settings.get().port, port)
        settings.update(port=port)
        url = f"http://{HOST}:{port}"

    from .main import create_app

    # The window and the server share the same settings store.
    app = create_app(settings=settings)
    # log_config=None: uvicorn's default logging writes to stderr, which pythonw doesn't have.
    # timeout_graceful_shutdown: the dashboard's live-update stream never ends on its own, so
    # don't wait for it forever when quitting.
    server = uvicorn.Server(
        uvicorn.Config(app, host=HOST, port=settings.get().port, log_config=None, timeout_graceful_shutdown=2)
    )
    # Phone companion: the same server also listens on the local network address (loopback works as ever if it can't).
    sockets = _companion_sockets(app.state.runtime.companion, settings.get().port)
    thread = threading.Thread(target=server.run, kwargs={"sockets": sockets}, name="uvicorn", daemon=True)
    thread.start()
    for _ in range(150):
        if server.started or not thread.is_alive():
            break
        time.sleep(0.1)
    if not server.started:
        error_box(f"Divine Pulse couldn't start its local server on port {settings.get().port}.\n\nDetails are in {DATA_DIR / 'tracker.log'}.")
        return

    settled = False
    try:
        window = desktop.DesktopApp(url, settings, app.state, server)
        settled = window.run()
    finally:
        app.state.events.close()
        server.should_exit = True
        thread.join()
    _end(settled, window.behaviour.end_without_finalising)


def _end(settled: bool, without_finalising: bool) -> None:
    """After the window has closed and the server has stopped: everything of the app's own has finished. End the
    process at once, skipping Python's shutdown, when a thread pywebview started is still waiting on the window that
    has gone (Python would wait for it for good as it exits), or where the platform says its GUI runtime can still
    call into Python as it finalises (Windows: the process could die with a crash code after a clean quit, #588)."""
    if settled and not without_finalising:
        return
    if not settled:
        log.warning("Ending the process: a window thread wouldn't finish.")
    logging.shutdown()
    for stream in (sys.stdout, sys.stderr):  # None under pythonw
        try:
            if stream is not None:
                stream.flush()
        except (OSError, ValueError):
            pass
    os._exit(0)


if __name__ == "__main__":
    main()
