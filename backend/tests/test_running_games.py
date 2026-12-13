"""Finding running emulators and the Fire Emblem game open in each (stage 1 of more games, #352)."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.domain.games import CITRA_FAMILY, GAMES, game_in_title, program_name, program_stem, same_path
from app.domain.settings import Settings
from app.infrastructure import running_games
from app.infrastructure.running_games import ProcessGameDetector, RunningGames, known_programs
from app.main import create_app


def fake_memory(processes: dict[int, tuple[str, str | None, list[str]]]):
    """A stand-in for app.system.memory: pid -> (executable name, path, window titles)."""
    return SimpleNamespace(
        find_processes=lambda names: [(pid, exe) for pid, (exe, _p, _t) in processes.items() if exe in names],
        process_path=lambda pid: processes[pid][1],
        window_titles=lambda pid: processes[pid][2],
    )


@pytest.mark.parametrize("title, game", [
    ("Citra Nightly 2104 | Fire Emblem Awakening", "fea"),
    ("Azahar 2121.2 | Fire Emblem Awakening", "fea"),
    ("Lime3DS 2119 | ファイアーエムブレム 覚醒", "fea"),
    ("Eden | v0.0.3 | Fire Emblem™: Three Houses (1.2.0)", "fe3h"),
    ("Ryujinx 1.3.2 - FIRE EMBLEM THREE HOUSES v1.2.0", "fe3h"),
    ("Eden | Fire Emblem: Trois Maisons", "fe3h"),
    ("Citra Nightly 2104", None),
    ("Azahar 2121.2 | Fire Emblem Fates", None),
])
def test_the_game_is_read_from_the_window_title(title, game):
    found = game_in_title(title)
    assert (found.id if found else None) == game


def test_a_title_names_only_a_game_for_the_emulators_console():
    assert game_in_title("Citra | Fire Emblem: Three Houses", "3ds") is None
    assert game_in_title("Citra | Fire Emblem Awakening", "3ds").id == "fea"


def test_every_citra_fork_is_known_on_every_computer():
    names = {exe for p in CITRA_FAMILY for exe in p.executables}
    for exe in ("citra-qt.exe", "citra-qt", "azahar.exe", "azahar", "lime3ds-gui.exe", "lime3ds", "mandarine-qt.exe",
                "borked3ds.exe"):
        assert exe in names
    assert all(p.console == "3ds" for p in CITRA_FAMILY)


def test_the_switch_programs_are_the_ones_the_tracker_reads():
    switch = [p for p in known_programs() if p.console == "switch"]
    assert {"Eden", "FE3H Recomp"} <= {p.name for p in switch}
    assert next(p for p in switch if p.name == "FE3H Recomp").game == "fe3h"


def test_running_emulators_and_their_games_are_found():
    memory = fake_memory({
        30: ("azahar.exe", r"C:\Emus\Azahar\azahar.exe", ["Azahar 2121 | Fire Emblem Awakening"]),
        10: ("citra-qt.exe", r"D:\Citra\citra-qt.exe", ["Citra Nightly 2104"]),
        20: ("eden.exe", r"C:\Eden\eden.exe", ["Eden | Fire Emblem: Three Houses"]),
        40: ("notepad.exe", r"C:\Windows\notepad.exe", ["Fire Emblem Awakening notes"]),
        50: ("fe3hrecomp.exe", r"C:\FE3H\fe3hrecomp.exe", []),
    })
    found = ProcessGameDetector(memory).running()
    assert [(r.pid, r.name, r.console, r.game, r.added) for r in found] == [
        (10, "Citra", "3ds", None, False),
        (20, "Eden", "switch", "fe3h", False),
        (30, "Azahar", "3ds", "fea", False),
        (50, "FE3H Recomp", "switch", "fe3h", False),
    ]
    assert found[0].title == "Citra Nightly 2104"


@pytest.mark.parametrize("path, stem", [
    (r"E:\Forks\MyCitra.exe", "MyCitra"),
    ("/opt/emus/Lime3DS.AppImage", "Lime3DS"),
    ("/usr/bin/azahar", "azahar"),
    (r"  C:\Emus\citra-qt.exe  ", "citra-qt"),
])
def test_program_stem_reads_either_kind_of_path_on_any_os(path, stem):
    assert program_stem(path) == stem


def test_an_added_path_finds_a_fork_the_app_does_not_know():
    memory = fake_memory({
        7: ("mycitra.exe", r"E:\Forks\MyCitra.exe", ["MyCitra 1.0 | Fire Emblem Awakening"]),
        8: ("other.exe", r"E:\Other\other.exe", ["Fire Emblem Awakening"]),
    })
    found = ProcessGameDetector(memory).running([r"e:/forks/mycitra.exe", "  "])
    assert [(r.pid, r.name, r.console, r.game, r.added, r.path) for r in found] == [
        (7, "MyCitra", "3ds", "fea", True, r"E:\Forks\MyCitra.exe"),
    ]


def test_an_added_path_marks_a_known_emulator_at_that_place():
    memory = fake_memory({
        1: ("citra-qt.exe", r"D:\Citra 3DS Emulator\citra-qt.exe", []),
        2: ("citra-qt.exe", r"C:\Other\citra-qt.exe", []),
    })
    found = ProcessGameDetector(memory).running([r"D:\Citra 3DS Emulator\citra-qt.exe"])
    assert [(r.pid, r.added) for r in found] == [(1, True), (2, False)]


def test_paths_are_compared_without_case_or_slash_kind():
    assert program_name(r"D:\Citra 3DS Emulator\Citra-QT.exe") == "citra-qt.exe"
    assert program_name("/Applications/Azahar.app/Contents/MacOS/azahar") == "azahar"
    assert same_path(r"D:\Citra\citra-qt.exe", "d:/citra/CITRA-QT.EXE")
    assert not same_path(r"D:\Citra\citra-qt.exe", r"D:\Citra2\citra-qt.exe")


def test_emulator_paths_are_kept_tidy():
    s = Settings(emulator_paths=["  C:/a.exe ", "", "C:/a.exe", "C:/b.exe", "x" * 1025])
    assert s.emulator_paths == ["C:/a.exe", "C:/b.exe"]
    assert Settings().emulator_paths == []


def test_overview_lists_games_running_programs_and_paths(tmp_path):
    exe = tmp_path / "citra-qt.exe"
    exe.write_bytes(b"")
    memory = fake_memory({5: ("citra-qt.exe", str(exe), ["Citra | Fire Emblem Awakening"])})
    view = RunningGames(ProcessGameDetector(memory)).overview([str(exe), str(tmp_path / "gone.exe")])
    assert [g["id"] for g in view["games"]] == [g.id for g in GAMES]
    assert view["running"] == [{
        "name": "Citra", "console": "3ds", "console_name": "Nintendo 3DS", "pid": 5, "path": str(exe), "game": "fea",
        "title": "Citra | Fire Emblem Awakening", "added": True,
    }]
    assert [(p["exists"], p["program"]) for p in view["paths"]] == [(True, "citra-qt.exe"), (False, "gone.exe")]
    assert "FE3H Recomp" not in {e["name"] for e in view["emulators"]}  # a port, not an emulator


def test_the_games_endpoint_uses_the_saved_emulator_paths(tmp_path, monkeypatch):
    seen = []

    class Detector:
        programs = known_programs()

        def running(self, added):
            seen.append(list(added))
            return []

    monkeypatch.setattr(running_games, "ProcessGameDetector", Detector)
    with TestClient(create_app(tmp_path, background=False)) as client:
        saved = client.put("/api/settings", json={"emulator_paths": [r"D:\Citra\citra-qt.exe"]}).json()
        assert saved["emulator_paths"] == [r"D:\Citra\citra-qt.exe"]
        body = client.get("/api/games").json()
        assert seen[-1] == [r"D:\Citra\citra-qt.exe"]
        assert body["running"] == [] and body["paths"][0]["program"] == "citra-qt.exe"
        assert client.put("/api/settings", json={"emulator_paths": []}).json()["emulator_paths"] == []
