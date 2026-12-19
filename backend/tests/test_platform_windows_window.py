"""How the window is put back, focused and restored on Windows (system/platform/windows.py's Window and the helpers
around it), with a stand-in for user32 and the placement calls, so this runs on every OS."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.system.platform import base, windows
from app.system.platform.windows import SW_RESTORE, SW_SHOWMAXIMIZED, SW_SHOWNORMAL, Window

PLACE = {"x": 2800, "y": 200, "width": 1000, "height": 700, "maximized": False, "physical": True}


class User32:
    """The user32 calls the window code makes, recorded; each answers with what the test set."""

    def __init__(self, **answers):
        self.answers = answers
        self.calls: list[tuple] = []

    def __getattr__(self, name):
        def call(*args):
            self.calls.append((name, *args))
            answer = self.answers.get(name)
            if isinstance(answer, Exception):
                raise answer
            return answer(*args) if callable(answer) else answer

        return call


@pytest.fixture
def user32(monkeypatch):
    def use(**answers) -> User32:
        fake = User32(**answers)
        monkeypatch.setattr(windows.ctypes, "windll", SimpleNamespace(user32=fake), raising=False)
        return fake

    return use


class FakeWindow:
    """A pywebview window: its native handle, and what was asked of it."""

    def __init__(self, handle: int | None = 0x1234, x=100, y=80, width=1200, height=800):
        self.native = SimpleNamespace(Handle=SimpleNamespace(ToInt64=lambda: handle)) if handle else None
        self.x, self.y, self.width, self.height = x, y, width, height
        self.shown = 0
        self.maximized = 0
        self.on_top_set: list[bool] = []

    def show(self):
        self.shown += 1

    def maximize(self):
        self.maximized += 1

    @property
    def on_top(self):
        return self.on_top_set[-1] if self.on_top_set else False

    @on_top.setter
    def on_top(self, value):
        self.on_top_set.append(value)


@pytest.fixture
def placement(monkeypatch):
    """Stand-ins for place_window and window_geometry: what was placed, and the geometry Windows reports."""
    placed: list[tuple] = []
    monkeypatch.setattr(windows, "place_window", lambda hwnd, geo, show_cmd=0: placed.append((hwnd, geo, show_cmd)))
    monkeypatch.setattr(windows, "window_geometry", lambda hwnd: {**PLACE, "hwnd": hwnd})
    return placed


# hwnd and on_screen


def test_the_handle_is_the_native_windows_handle():
    assert Window.hwnd(FakeWindow(handle=0x1234)) == 0x1234


def test_a_window_without_a_native_handle_has_none():
    assert Window.hwnd(FakeWindow(handle=None)) is None
    assert Window.hwnd(object()) is None


def test_a_place_is_on_screen_when_a_monitor_holds_its_title_bar(user32):
    fake = user32(MonitorFromPoint=lambda point, flags: 0x10 if point.x < 1920 else 0)
    assert Window().on_screen(100, 50)
    assert not Window().on_screen(4000, 50)
    point, flags = fake.calls[0][1:]
    assert (point.x, point.y, flags) == (160, 70, 0)  # inside the title bar; MONITOR_DEFAULTTONULL


def test_when_monitors_cant_be_asked_the_saved_place_is_trusted(user32):
    user32(MonitorFromPoint=OSError("no user32"))
    assert Window().on_screen(-5000, -5000)


# before_show


def test_nothing_is_placed_without_a_saved_place_or_a_handle(placement):
    Window().before_show(FakeWindow(), None)
    Window().before_show(FakeWindow(handle=None), PLACE)
    assert placement == []


def test_the_window_is_put_back_while_still_hidden(placement, caplog):
    caplog.set_level("INFO")
    Window().before_show(FakeWindow(handle=0x99), PLACE)
    assert placement == [(0x99, PLACE, 0)]  # SW_HIDE: pywebview shows it right after
    assert "Window placed at" in caplog.text


def test_a_failure_to_place_the_window_is_logged_not_raised(monkeypatch, caplog):
    monkeypatch.setattr(windows, "place_window", lambda *a, **k: (_ for _ in ()).throw(OSError("access denied")))
    Window().before_show(FakeWindow(), PLACE)
    assert "Could not put the window back where it was" in caplog.text


# current_place and restore_place


def test_the_place_saved_is_windows_own_record_when_there_is_a_handle(placement):
    assert Window().current_place(FakeWindow(handle=0x77), {}, (800, 600)) == {**PLACE, "hwnd": 0x77}


def test_without_a_handle_the_place_comes_from_pywebviews_bounds(placement):
    assert Window().current_place(FakeWindow(handle=None), {}, (800, 600)) == {
        "x": 100, "y": 80, "width": 1200, "height": 800, "maximized": False}
    # A minimized window's placeholder position keeps the saved place.
    assert Window().current_place(FakeWindow(handle=None, x=-32000, y=-32000, width=160), {}, (800, 600)) is None


@pytest.mark.parametrize(("maximized", "show_cmd"), [(False, SW_SHOWNORMAL), (True, SW_SHOWMAXIMIZED)])
def test_leaving_full_screen_goes_back_to_the_physical_place(placement, maximized, show_cmd):
    window = FakeWindow(handle=0x55)
    place = {**PLACE, "maximized": maximized}
    Window().restore_place(window, place)
    assert placement == [(0x55, place, show_cmd)]
    assert window.maximized == 0


def test_a_place_without_physical_pixels_is_restored_the_pywebview_way(placement):
    window = FakeWindow(handle=0x55)
    Window().restore_place(window, {"x": 1, "y": 2, "width": 3, "height": 4, "maximized": True})
    assert placement == [] and window.maximized == 1
    no_handle = FakeWindow(handle=None)
    Window().restore_place(no_handle, {**PLACE, "maximized": True})
    assert placement == [] and no_handle.maximized == 1


# focus


def test_focus_restores_a_minimized_window_and_brings_it_forward(user32):
    fake = user32(IsIconic=1)
    window = FakeWindow(handle=0x42)
    Window().focus(window)
    assert window.shown == 1
    assert ("ShowWindow", 0x42, SW_RESTORE) in fake.calls
    assert window.on_top_set == [True, False]  # to the front, without staying on top


def test_focus_leaves_a_window_that_isnt_minimized_as_it_is(user32):
    fake = user32(IsIconic=0)
    window = FakeWindow(handle=0x42)
    Window().focus(window)
    assert not any(call[0] == "ShowWindow" for call in fake.calls)
    assert window.shown == 1 and window.on_top_set == [True, False]


def test_focus_without_a_handle_still_shows_the_window(user32):
    fake = user32()
    window = FakeWindow(handle=None)
    Window().focus(window)
    assert window.shown == 1 and fake.calls == []


# Messages and folders


@pytest.mark.parametrize(("answer", "said"), [(windows.IDYES, "yes"), (windows.IDNO, "no"), (windows.IDCANCEL, "cancel"),
                                              (0, "cancel")])
def test_ask_turns_the_message_box_answer_into_a_word(user32, answer, said):
    fake = user32(MessageBoxW=answer)
    assert windows.ask("Keep the old run?", "Divine Pulse") == said
    assert fake.calls == [("MessageBoxW", None, "Keep the old run?", "Divine Pulse", windows.MB_YESNOCANCEL_QUESTION)]


def test_an_error_box_that_cannot_be_shown_is_logged(user32, caplog):
    user32(MessageBoxW=OSError("no desktop"))
    windows.error_box("The data folder can't be written.")
    assert "Couldn't show the error: The data folder can't be written." in caplog.text


def test_an_error_box_is_an_error_icon_with_the_apps_name(user32):
    fake = user32(MessageBoxW=1)
    windows.error_box("Something went wrong.")
    assert fake.calls == [("MessageBoxW", None, "Something went wrong.", "Divine Pulse", windows.MB_ICONERROR)]


def test_folders_open_in_explorer(monkeypatch, tmp_path):
    launched = []
    monkeypatch.setattr(windows, "launch", lambda args: launched.append(args))
    windows.open_folder(tmp_path)
    assert launched == [["explorer", str(tmp_path)]]


def test_window_is_the_platforms_window_behaviour():
    assert issubclass(Window, base.WindowBehaviour) and Window.gui == "edgechromium"
