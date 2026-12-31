"""Game files > NSP files: prod.keys and the game's NSPs suggested from the emulator's folders (paths only)."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.infrastructure import game_file_suggestions as found
from app.infrastructure.game_file_suggestions import eden_game_dirs, nsp_part, ryujinx_game_dirs, suggestions
from app.main import create_app


def touch(path: Path, text: str = "") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


def eden_config(user: Path, *folders: tuple[str, bool]) -> None:
    lines = ["[UI]", "Paths\\gamedirs\\1\\path=SDMC", "Paths\\gamedirs\\2\\path=UserNAND",
             "Paths\\gamedirs\\3\\path=SysNAND"]
    for number, (folder, deep) in enumerate(folders, start=4):
        lines += [f"Paths\\gamedirs\\{number}\\path={folder}", f"Paths\\gamedirs\\{number}\\deep_scan\\default=false",
                  f"Paths\\gamedirs\\{number}\\deep_scan={'true' if deep else 'false'}"]
    lines.append(f"Paths\\gamedirs\\size={len(folders) + 3}")
    touch(user / "config" / "qt-config.ini", "\n".join(lines) + "\n")


@pytest.mark.parametrize(("name", "part"), [
    ("Fire Emblem Three Houses.nsp", "base"),
    ("Fire Emblem Three Houses [010055D009F78000][v0].nsp", "base"),
    ("Fire Emblem Three Houses [010055D009F78800][v262144].nsp", "update"),
    ("Fire Emblem_ Three Houses [UPD] 1.2.0.nsp", "update"),
    ("Fire Emblem Three Houses [010055D009F79001].nsp", "dlc"),
    ("Fire Emblem Three Houses - Cindered Shadows.nsp", "dlc"),
    ("FE3H DLC Expansion Pass.nsp", "dlc"),
    ("Fire Emblem Engage [0100A6301214E000].nsp", None),
    ("Three Houses fan theme [0100A6301214E000].nsp", None),  # another game's title ID wins over the name
    ("Super Mario Odyssey.nsp", None),
])
def test_nsp_part_reads_the_title_id_first_then_the_name(name, part):
    assert nsp_part(name) == part


def test_eden_game_dirs_skip_its_virtual_folders_and_keep_deep_scan(tmp_path):
    eden_config(tmp_path, ("D:/Switch Games", False), ("E:/More", True))
    config = tmp_path / "config" / "qt-config.ini"
    config.write_text("Paths\\external_content_dirs\\1\\path=F:/Updates\n" + config.read_text(encoding="utf-8"),
                      encoding="utf-8")
    assert eden_game_dirs(config) == [(Path("D:/Switch Games"), False), (Path("E:/More"), True),
                                      (Path("F:/Updates"), False)]
    assert eden_game_dirs(tmp_path / "missing.ini") == []


def test_eden_game_dirs_take_off_the_quotes_eden_adds(tmp_path):
    # Eden quotes a value with a character such as & , or ' in it.
    eden_config(tmp_path, ('"D:/Updates & DLCs"', False), ('""', False), ("E:/Plain", False))
    assert eden_game_dirs(tmp_path / "config" / "qt-config.ini") == [
        (Path("D:/Updates & DLCs"), False), (Path("E:/Plain"), False)]


def test_ryujinx_game_dirs_read_config_json_and_survive_a_damaged_one(tmp_path):
    config = touch(tmp_path / "Config.json", json.dumps({"game_dirs": ["/games", "", 3]}))
    assert ryujinx_game_dirs(config) == [(Path("/games"), True)]
    touch(config, "{not json")
    assert ryujinx_game_dirs(config) == []
    touch(config, json.dumps(["a list"]))
    assert ryujinx_game_dirs(config) == []


def test_windows_eden_keys_and_game_folder(tmp_path, as_platform):
    as_platform("win32")
    appdata = tmp_path / "Roaming"
    games = tmp_path / "Switch Games"
    keys = touch(appdata / "eden" / "keys" / "prod.keys", "secret = 00")
    dlc = touch(games / "Fire Emblem Three Houses [010055D009F79001].nsp")
    update = touch(games / "Fire Emblem Three Houses [010055D009F78800][v262144].nsp")
    base = touch(games / "Fire Emblem Three Houses.nsp")
    touch(games / "Fire Emblem Engage [0100A6301214E000].nsp")
    touch(games / "Fire Emblem Three Houses.xci")
    dlc2 = touch(games / "Updates & DLCs" / "Fire Emblem Three Houses [New Attire][010055D009F79002][US][v262144].nsp")
    touch(games / "Updates & DLCs" / "Fire Emblem Warriors Three Hopes (Update 1.0.2).nsp")
    touch(games / "a" / "b" / "Fire Emblem Three Houses (copy).nsp")  # two levels down, not deep-scanned: left out
    eden_config(appdata / "eden", (str(games), False))
    result = suggestions(env={"APPDATA": str(appdata)}, home=tmp_path)
    assert result["keys"] == {"path": str(keys), "source": "Eden"}
    assert result["nsps"] == [{"path": str(base), "part": "base", "source": "Eden"},
                              {"path": str(update), "part": "update", "source": "Eden"},
                              {"path": str(dlc), "part": "dlc", "source": "Eden"},
                              {"path": str(dlc2), "part": "dlc", "source": "Eden"}]
    assert "secret" not in json.dumps(result)  # the keys file's contents are never read


def test_a_deep_scanned_folder_is_searched_a_few_levels_down(tmp_path, as_platform):
    as_platform("win32")
    appdata = tmp_path / "Roaming"
    games = tmp_path / "games"
    near = touch(games / "a" / "b" / "Fire Emblem Three Houses.nsp")
    touch(games / "a" / "b" / "c" / "d" / "Fire Emblem Three Houses [010055D009F78800].nsp")  # too deep
    eden_config(appdata / "eden", (str(games), True), (str(tmp_path / "gone"), True))
    result = suggestions(env={"APPDATA": str(appdata)}, home=tmp_path)
    assert result == {"keys": None, "nsps": [{"path": str(near), "part": "base", "source": "Eden"}]}


def test_linux_ryujinx_keys_and_game_dirs(tmp_path, as_platform):
    as_platform("linux")
    root = tmp_path / ".config" / "Ryujinx"
    games = tmp_path / "roms"
    keys = touch(root / "system" / "prod.keys")
    update = touch(games / "switch" / "Fire Emblem Three Houses [010055D009F78800].nsp")
    touch(root / "Config.json", json.dumps({"game_dirs": [str(games), str(games)]}))  # listed twice: found once
    result = suggestions(env={}, home=tmp_path)
    assert result["keys"] == {"path": str(keys), "source": "Ryujinx"}
    assert result["nsps"] == [{"path": str(update), "part": "update", "source": "Ryujinx"}]


def test_macos_prefers_edens_keys_and_finds_both_emulators_games(tmp_path, as_platform):
    as_platform("darwin")
    support = tmp_path / "Library" / "Application Support"
    eden_keys = touch(support / "eden" / "keys" / "prod.keys")
    touch(support / "Ryujinx" / "system" / "prod.keys")
    base = touch(tmp_path / "eden-games" / "Fire Emblem Three Houses.nsp")
    dlc = touch(tmp_path / "ryu-games" / "Fire Emblem Three Houses - Cindered Shadows.nsp")
    eden_config(support / "eden", (str(tmp_path / "eden-games"), False))
    touch(support / "Ryujinx" / "Config.json", json.dumps({"game_dirs": [str(tmp_path / "ryu-games")]}))
    result = suggestions(env={}, home=tmp_path)
    assert result["keys"] == {"path": str(eden_keys), "source": "Eden"}
    assert [(item["path"], item["source"]) for item in result["nsps"]] == [(str(base), "Eden"), (str(dlc), "Ryujinx")]


def test_no_emulator_suggests_nothing(tmp_path, as_platform):
    as_platform("linux")
    assert suggestions(env={}, home=tmp_path) == {"keys": None, "nsps": []}


def test_a_huge_folder_is_not_searched_forever(tmp_path, as_platform, monkeypatch):
    as_platform("win32")
    monkeypatch.setattr(found, "MAX_ENTRIES", 5)
    appdata = tmp_path / "Roaming"
    games = tmp_path / "games"
    for number in range(20):
        touch(games / f"Fire Emblem Three Houses {number:02}.nsp")
    eden_config(appdata / "eden", (str(games), False))
    assert len(suggestions(env={"APPDATA": str(appdata)}, home=tmp_path)["nsps"]) == 5


def test_route_returns_the_suggestions(tmp_path, monkeypatch):
    monkeypatch.setattr(found, "suggestions", lambda: {"keys": {"path": "k", "source": "Eden"}, "nsps": []})
    with TestClient(create_app(tmp_path / "data", background=False)) as client:
        response = client.get("/api/game-assets/suggestions")
    assert response.status_code == 200
    assert response.json() == {"keys": {"path": "k", "source": "Eden"}, "nsps": []}
