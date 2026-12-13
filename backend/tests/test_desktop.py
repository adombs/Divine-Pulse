"""The desktop window (desktop.py) and its place on each OS (system/platform/windows.py, macos.py)."""

import ctypes
import sys
from types import SimpleNamespace

import pytest

from app.system.platform import macos, windows
from app.system.platform.windows import SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED, WPF_RESTORETOMAXIMIZED, geometry_from_placement

SW_SHOWNORMAL = 1


@pytest.mark.parametrize("success", [True, False])
def test_packaged_desktop_check_exits_before_starting_server_or_reader(monkeypatch, success):
    from app import __main__ as launcher, desktop

    monkeypatch.setattr(sys, "argv", ["Divine Pulse.exe", "--check-desktop"])
    monkeypatch.setattr(desktop, "check_desktop", lambda: success)
    monkeypatch.setattr(launcher, "SettingsStore", lambda: pytest.fail("Desktop check must not open user settings"))
    with pytest.raises(SystemExit) as result:
        launcher.main()
    assert result.value.code == (0 if success else 1)


def test_export_dialog_saves_json_only_to_the_selected_path(monkeypatch, tmp_path):
    from app.desktop import ExportDialogs

    target = tmp_path / "chosen.json"
    calls = []
    bridge = ExportDialogs()
    bridge._window = SimpleNamespace(create_file_dialog=lambda *args, **kwargs: calls.append(kwargs) or (str(target),))
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FileDialog=SimpleNamespace(SAVE=1)))
    content = '{"format": "fe3h-run", "version": 1}'
    assert bridge.save_export("somewhere/run.json", content)
    assert target.read_text(encoding="utf-8") == content
    assert calls[0]["save_filename"] == "run.json"


def test_export_dialog_cancel_and_invalid_json_do_not_write(monkeypatch, tmp_path):
    from app.desktop import ExportDialogs

    calls = []
    bridge = ExportDialogs()
    bridge._window = SimpleNamespace(create_file_dialog=lambda *args, **kwargs: calls.append(kwargs))
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FileDialog=SimpleNamespace(SAVE=1)))
    assert bridge.save_export("run.json", "{}") is False
    with pytest.raises(ValueError):
        bridge.save_export("run.json", "invalid")
    assert len(calls) == 1
    assert not list(tmp_path.iterdir())


def _media_bridge(monkeypatch, selected):
    from app.desktop import ExportDialogs

    calls = []
    bridge = ExportDialogs()
    bridge._window = SimpleNamespace(create_file_dialog=lambda *args, **kwargs: calls.append((args, kwargs)) or selected)
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FileDialog=SimpleNamespace(SAVE=1, FOLDER=2)))
    return bridge, calls


def test_a_video_is_saved_in_pieces_to_the_chosen_path(monkeypatch, tmp_path):
    import base64

    target = tmp_path / "replay.mp4"
    bridge, calls = _media_bridge(monkeypatch, (str(target),))
    video = b"\x00\x00\x00\x18ftypisom" + bytes(range(256)) * 10
    token = bridge.begin_media_save("mp4", ["folder/Battle replay.mp4"])
    assert calls[0][1]["save_filename"] == "Battle replay.mp4"
    for at in range(0, len(video), 1000):
        assert bridge.write_media_chunk(token, 0, base64.b64encode(video[at:at + 1000]).decode())
    assert not target.exists()  # still a .part until it's finished
    assert bridge.finish_media_save(token) == [str(target)]
    assert target.read_bytes() == video
    assert [p.name for p in tmp_path.iterdir()] == ["replay.mp4"]


def test_several_images_go_into_the_chosen_folder_without_overwriting(monkeypatch, tmp_path):
    import base64

    (tmp_path / "Team loadouts.png").write_bytes(b"old")
    bridge, calls = _media_bridge(monkeypatch, (str(tmp_path),))
    png = b"\x89PNG\r\n\x1a\n" + b"data"
    token = bridge.begin_media_save("png", ["Team loadouts.png", "Team stats.png"])
    assert calls[0][0] == (2,)
    for index in (0, 1):
        bridge.write_media_chunk(token, index, base64.b64encode(png).decode())
    saved = bridge.finish_media_save(token)
    assert [p.split("\\")[-1].split("/")[-1] for p in saved] == ["Team loadouts (2).png", "Team stats.png"]
    assert (tmp_path / "Team loadouts.png").read_bytes() == b"old"
    assert (tmp_path / "Team stats.png").read_bytes() == png


def test_a_media_save_refuses_wrong_files_and_cleans_up(monkeypatch, tmp_path):
    import base64

    bridge, _ = _media_bridge(monkeypatch, (str(tmp_path / "x.mp4"),))
    with pytest.raises(ValueError):
        bridge.begin_media_save("exe", ["x.exe"])
    with pytest.raises(ValueError):
        bridge.begin_media_save("mp4", ["x.png"])
    token = bridge.begin_media_save("mp4", ["x.mp4"])
    bridge.write_media_chunk(token, 0, base64.b64encode(b"not a video at all").decode())
    with pytest.raises(ValueError):
        bridge.finish_media_save(token)
    assert not list(tmp_path.iterdir())
    token = bridge.begin_media_save("mp4", ["x.mp4"])
    assert bridge.cancel_media_save(token)
    assert not list(tmp_path.iterdir())


def test_a_cancelled_media_dialog_saves_nothing(monkeypatch):
    bridge, _ = _media_bridge(monkeypatch, None)
    assert bridge.begin_media_save("png", ["a.png", "b.png"]) is None


def test_geometry_keeps_the_normal_bounds_and_the_maximized_state():
    rect = (2800, 200, 3800, 900)  # physical pixels on a second monitor
    expected = {"x": 2800, "y": 200, "width": 1000, "height": 700, "physical": True}
    assert geometry_from_placement(SW_SHOWNORMAL, 0, rect) == {**expected, "maximized": False}
    assert geometry_from_placement(SW_SHOWMAXIMIZED, 0, rect) == {**expected, "maximized": True}
    # Minimized: maximized only if it goes back to maximized.
    assert geometry_from_placement(SW_SHOWMINIMIZED, WPF_RESTORETOMAXIMIZED, rect)["maximized"] is True
    assert geometry_from_placement(SW_SHOWMINIMIZED, 0, rect)["maximized"] is False


@pytest.mark.skipif(sys.platform != "win32", reason="Windows window placement")
def test_a_window_goes_back_where_it_was_saved():
    from app.system.platform.windows import place_window, window_geometry

    user32 = ctypes.windll.user32
    user32.CreateWindowExW.restype = ctypes.c_void_p
    user32.CreateWindowExW.argtypes = [ctypes.c_uint, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint] + [ctypes.c_int] * 4 + [ctypes.c_void_p] * 4
    hwnd = user32.CreateWindowExW(0, "STATIC", "placement test", 0x00CF0000, 0, 0, 300, 200, None, None, None, None)  # hidden
    assert hwnd
    try:
        geo = {"x": 120, "y": 90, "width": 640, "height": 480, "maximized": False, "physical": True}
        place_window(hwnd, geo)
        assert window_geometry(hwnd) == geo
        assert not user32.IsWindowVisible(ctypes.c_void_p(hwnd))  # placing it doesn't show it
    finally:
        user32.DestroyWindow(ctypes.c_void_p(hwnd))


def test_window_mode_switches_fullscreen_once_and_keeps_the_windowed_place(tmp_path, monkeypatch):
    from app.config import SettingsStore
    from app.desktop import DesktopApp

    # The place saved from pywebview's bounds (Windows without a handle; Linux always).
    monkeypatch.setattr(windows.Window, "hwnd", staticmethod(lambda window: None))

    class FakeWindow:
        x, y, width, height = 100, 80, 1200, 800
        toggles = 0

        def toggle_fullscreen(self):
            self.toggles += 1
            self.x, self.y, self.width, self.height = 0, 0, 2560, 1440

    store = SettingsStore(tmp_path / "settings.json")
    app = DesktopApp("http://127.0.0.1", store, None, None, windows.Window())
    app.window = w = FakeWindow()
    app.set_window_mode("windowed")
    assert w.toggles == 0
    app.set_window_mode("fullscreen")
    app.set_window_mode("fullscreen")
    assert w.toggles == 1
    windowed = {"x": 100, "y": 80, "width": 1200, "height": 800, "maximized": False}
    assert store.get().window == windowed
    app._save_geometry()  # while fullscreen the windowed place stays saved
    assert store.get().window == windowed
    app.set_window_mode("windowed")
    assert w.toggles == 2


def test_macos_keeps_the_window_place_itself(tmp_path, monkeypatch):
    """On macOS a place saved by an earlier version is never passed to pywebview (it crashed opening a window off
    screen), nothing is saved from pywebview's bounds, and macOS's frame autosave restores and remembers it."""
    from app.config import SettingsStore
    from app.desktop import DesktopApp

    store = SettingsStore(tmp_path / "settings.json")
    store.update(window={"x": -1300, "y": -338, "width": 1300, "height": 850, "maximized": False})

    class FakeWindow:
        x, y, width, height = 5, 6, 1000, 700

    app = DesktopApp("http://x", store, object(), None, macos.Window())
    assert app.behaviour.saved_place(store.get().window) == {}
    app.window = FakeWindow()
    app._save_geometry()
    assert store.get().window == {"x": -1300, "y": -338, "width": 1300, "height": 850, "maximized": False}

    calls = []

    class Native:
        behavior, mask = 4, 0

        def setFrameUsingName_(self, name):
            calls.append(("restore", name))

        def setFrameAutosaveName_(self, name):
            calls.append(("autosave", name))

        def collectionBehavior(self):
            return self.behavior

        def setCollectionBehavior_(self, value):
            self.behavior = value

        def styleMask(self):
            return self.mask

        def toggleFullScreen_(self, _sender):
            calls.append("toggle")
            self.mask ^= macos.NS_FULLSCREEN_MASK

    native = Native()
    macos.keep_frame(native)
    assert calls == [("restore", "Divine Pulse"), ("autosave", "Divine Pulse")]
    assert native.behavior == 4 | macos.NS_FULLSCREEN_PRIMARY  # its green button can go full screen

    # Full screen follows the window's own state, so asking twice (or after the user left with Esc) is right.
    calls.clear()
    macos.fullscreen(native, True)
    macos.fullscreen(native, True)
    assert calls == ["toggle"]
    native.mask = 0  # the user left full screen with its green button
    macos.fullscreen(native, True)
    macos.fullscreen(native, False)
    assert calls == ["toggle", "toggle", "toggle"]


def test_macos_tab_reaches_links_and_buttons():
    """As in WebView2, Tab moves to every control, not only text fields (WKWebView's default without macOS's
    Keyboard navigation setting)."""
    set_to = []
    preferences = SimpleNamespace(setTabFocusesLinks_=set_to.append)
    web_view = SimpleNamespace(configuration=lambda: SimpleNamespace(preferences=lambda: preferences))
    macos.tab_to_every_control(web_view)
    assert set_to == [True]


def test_each_os_window_uses_its_own_web_view(monkeypatch):
    from app.system.platform import linux

    assert windows.Window().gui == "edgechromium"
    assert macos.Window().gui is None  # pywebview's default: WKWebView
    monkeypatch.setattr(linux, "has_qt", lambda: True)
    assert linux.Window().gui == "qt"
    monkeypatch.setattr(linux, "has_qt", lambda: False)
    for installed, gui in ((object(), "gtk"), (None, None)):
        monkeypatch.setattr(linux.importlib.util, "find_spec", lambda name, installed=installed: installed)
        assert linux.Window().gui == gui
    monkeypatch.undo()


def test_a_second_launch_brings_the_window_to_the_front():
    from app.desktop import DesktopApp
    from app.system.platform import linux

    calls = []

    class FakeWindow:
        def show(self):
            calls.append("show")

        def __setattr__(self, name, value):
            calls.append((name, value))

    app = DesktopApp("http://x", None, None, None, linux.Window())
    app.window = FakeWindow()
    app.show()
    assert calls == ["show", ("on_top", True), ("on_top", False)]


class _Event(list):
    def __iadd__(self, handler):
        self.append(handler)
        return self

    def fire(self):
        for handler in list(self):
            handler()


class _MiniWindow:
    def __init__(self, title, url, **options):
        self.title, self.url, self.options = title, url, options
        self.x, self.y, self.width, self.height = options.get("x") or 40, options.get("y") or 30, options["width"], options["height"]
        self.events = SimpleNamespace(before_show=_Event(), closing=_Event(), closed=_Event())
        self.shown = self.destroyed = 0

    def show(self):
        self.shown += 1

    def destroy(self):
        self.destroyed += 1
        self.events.closing.fire()
        self.events.closed.fire()


def _mini_app(tmp_path, monkeypatch):
    from app.config import SettingsStore
    from app.desktop import DesktopApp
    from app.system.platform import linux

    created = []

    def create_window(title, url, **options):
        created.append(_MiniWindow(title, url, **options))
        return created[-1]

    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(create_window=create_window))
    store = SettingsStore(tmp_path / "settings.json")
    app = DesktopApp("http://127.0.0.1:8765", store, SimpleNamespace(), None, linux.Window())
    app.window = SimpleNamespace(destroy=lambda: None, x=0, y=0, width=1500, height=940)
    return app, store, created


def test_the_mini_window_stays_on_top_and_opens_once(tmp_path, monkeypatch):
    app, store, created = _mini_app(tmp_path, monkeypatch)
    app.open_mini()
    app.open_mini()  # already open: brought forward, not opened again
    assert len(created) == 1
    mini = created[0]
    assert mini.options["on_top"] is True
    assert mini.url.startswith("http://127.0.0.1:8765/?mini=1")
    assert (mini.options["width"], mini.options["height"]) == (360, 560)
    assert mini.shown == 1


def test_the_mini_window_opens_where_it_was_left(tmp_path, monkeypatch):
    app, store, created = _mini_app(tmp_path, monkeypatch)
    app.open_mini()
    mini = created[0]
    mini.x, mini.y, mini.width, mini.height = 1600, 200, 400, 600
    mini.destroy()  # the user closes it
    assert app.mini is None
    assert store.get().mini_window == {"x": 1600, "y": 200, "width": 400, "height": 600, "maximized": False}
    app.open_mini()
    again = created[1]
    assert (again.options["x"], again.options["y"], again.options["width"], again.options["height"]) == (1600, 200, 400, 600)


def test_closing_the_main_window_closes_the_mini_window(tmp_path, monkeypatch):
    app, store, created = _mini_app(tmp_path, monkeypatch)
    app.open_mini()
    assert app._on_closing() is True
    assert created[0].destroyed == 1
    assert app.mini is None
    with pytest.raises(LookupError):  # not while quitting
        app.open_mini()
