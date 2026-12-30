"""The check that passes or fails a game-file import (gamefiles/verify.py), on output folders built with the real
Output (no game data in the repo). test_gamefiles_core.py covers a damaged and a missing file and the files macOS adds.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from PIL import Image
import pytest

from app.gamefiles import verify
from app.gamefiles.extract import FAMILIES
from app.gamefiles.output import MANIFEST, Output

PICTURE = Image.new("RGBA", (4, 4), (10, 20, 30, 255))


def folder(tmp_path: Path, *, dump: dict | None = None, families: dict | None = None) -> Path:
    out = Output(tmp_path / "out")
    out.image("images/a.png", PICTURE, source="test")
    out.json("data/b.json", {"x": 1}, source="test")
    out.write_manifest(dump=dump if dump is not None else {"version": "1.2.0", "dlc": []}, families=families or {})
    return out.root


def manifest(root: Path) -> dict:
    return json.loads((root / MANIFEST).read_text(encoding="utf-8"))


def save_manifest(root: Path, data) -> None:
    (root / MANIFEST).write_text(json.dumps(data), encoding="utf-8")


def edit_manifest(root: Path, change) -> None:
    data = manifest(root)
    change(data)
    save_manifest(root, data)


def add_raw(root: Path, rel: str, data: bytes, kind: str, **extra) -> None:
    """A file and a manifest entry whose size and hash match it, so only the later checks can object."""
    (root / rel).parent.mkdir(parents=True, exist_ok=True)
    (root / rel).write_bytes(data)
    record = {"kind": kind, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "source": "test", **extra}
    edit_manifest(root, lambda m: m["files"].__setitem__(rel, record))


# --- the report ------------------------------------------------------------------------------------------------------


def test_report_lines_start_with_a_summary():
    report = verify.Report(
        errors=["a: missing"], warnings=["b: fully transparent", "c: not in the manifest"], checked=3
    )
    assert not report.ok
    assert report.lines() == [
        "3 files checked: 1 errors, 2 warnings",
        "ERROR a: missing",
        "warning b: fully transparent",
        "warning c: not in the manifest",
    ]
    assert verify.Report().ok


# --- the manifest ----------------------------------------------------------------------------------------------------


def test_a_missing_manifest_is_an_error(tmp_path):
    root = folder(tmp_path)
    (root / MANIFEST).unlink()
    report = verify.check(root)
    assert len(report.errors) == 1 and report.errors[0].startswith(f"{MANIFEST}: ")
    assert report.checked == 0


def test_a_manifest_that_is_not_json_is_an_error(tmp_path):
    root = folder(tmp_path)
    (root / MANIFEST).write_text("{not json", encoding="utf-8")
    report = verify.check(root)
    assert len(report.errors) == 1 and report.errors[0].startswith(f"{MANIFEST}: ")


@pytest.mark.parametrize("data", [[], {"files": []}, {"format": 9}, {"files": "data/b.json"}])
def test_a_manifest_without_a_file_list_is_an_error(tmp_path, data):
    root = folder(tmp_path)
    save_manifest(root, data)
    assert verify.check(root).errors == [f"{MANIFEST}: missing or invalid file list"]


@pytest.mark.parametrize("families", [[], {"text": 1}, {"text": ["files"]}])
def test_invalid_extractor_summaries_are_an_error(tmp_path, families):
    root = folder(tmp_path)
    edit_manifest(root, lambda m: m.__setitem__("families", families))
    report = verify.check(root)
    assert report.errors == [f"{MANIFEST}: invalid extractor summaries"]
    assert report.checked == 2  # the files are still checked first


@pytest.mark.parametrize("dump", ["1.2.0", {"dlc": "cindered_shadows"}])
def test_invalid_game_information_is_an_error(tmp_path, dump):
    root = folder(tmp_path)
    edit_manifest(root, lambda m: m.__setitem__("dump", dump))
    assert verify.check(root).errors == [f"{MANIFEST}: invalid game information"]


def test_a_manifest_entry_without_its_fields_is_reported_not_raised(tmp_path):
    root = folder(tmp_path)
    edit_manifest(root, lambda m: m["files"].__setitem__("data/b.json", {"kind": "json"}))
    report = verify.check(root)
    assert len(report.errors) == 1
    assert report.errors[0].startswith("data/b.json: unreadable file or invalid manifest entry")


# --- each file -------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "rel", ["../outside.json", "data/../../outside.json", "data\\b.json", "C:/b.json", "data//b.json", "./data/b.json"]
)
def test_paths_outside_the_folder_or_oddly_written_are_refused(tmp_path, rel):
    root = folder(tmp_path)
    (tmp_path / "outside.json").write_text("{}", encoding="utf-8")
    record = manifest(root)["files"]["data/b.json"]
    edit_manifest(root, lambda m: m["files"].__setitem__(rel, record))
    assert verify.check(root).errors == [f"{rel}: invalid manifest path"]


def test_an_image_whose_size_differs_from_the_manifest_is_an_error(tmp_path):
    root = folder(tmp_path)
    edit_manifest(root, lambda m: m["files"]["images/a.png"].__setitem__("width", 8))
    assert verify.check(root).errors == ["images/a.png: size (4, 4) != manifest"]


def test_an_image_whose_pixels_differ_from_the_manifest_is_an_error(tmp_path):
    root = folder(tmp_path)
    edit_manifest(root, lambda m: m["files"]["images/a.png"].__setitem__("pixels", "0" * 64))
    assert verify.check(root).errors == ["images/a.png: pixels differ from the manifest"]


def test_a_fully_transparent_image_is_only_a_warning(tmp_path):
    out = Output(tmp_path / "out")
    out.image("images/blank.png", Image.new("RGBA", (4, 4), (0, 0, 0, 0)), source="test")
    out.write_manifest(dump={"dlc": []}, families={})
    report = verify.check(out.root)
    assert report.ok
    assert report.warnings == ["images/blank.png: fully transparent"]


def test_an_unreadable_image_is_an_error(tmp_path):
    root = folder(tmp_path)
    add_raw(root, "images/broken.png", b"not a png", "image", width=4, height=4, pixels="")
    report = verify.check(root)
    assert len(report.errors) == 1 and report.errors[0].startswith("images/broken.png: unreadable image")


def test_invalid_json_is_an_error(tmp_path):
    root = folder(tmp_path)
    add_raw(root, "data/broken.json", b"{not json", "json")
    report = verify.check(root)
    assert len(report.errors) == 1 and report.errors[0].startswith("data/broken.json: invalid JSON")


def test_other_kinds_are_checked_by_size_and_hash_only(tmp_path):
    root = folder(tmp_path)
    add_raw(root, "audio/bgm/a.ogg", b"OggS not really", "audio")
    assert verify.check(root).ok
    (root / "audio/bgm/a.ogg").write_bytes(b"OggS changed!!!")
    assert verify.check(root).errors == ["audio/bgm/a.ogg: damaged (size or sha256 differs from the manifest)"]


# --- a complete import -----------------------------------------------------------------------------------------------


def complete(tmp_path: Path, *, dlc: list[str], skipped: dict[str, list[str]] | None = None) -> Path:
    """An output folder with every required file and every extractor reporting files, as an import must produce."""
    out = Output(tmp_path / "out")
    for rel in sorted(verify.REQUIRED_FILES):
        if rel.endswith(".png"):
            out.image(rel, PICTURE, source="test")
        else:
            out.json(rel, {}, source="test")
    families = {name: {"files": 1, "skipped": (skipped or {}).get(name, [])} for name in FAMILIES}
    out.write_manifest(dump={"version": "1.2.0", "dlc": dlc}, families=families)
    return out.root


def test_a_complete_import_passes(tmp_path):
    report = verify.check(complete(tmp_path, dlc=["cindered_shadows", "auxiliary_battle_maps"]), require_complete=True)
    assert report.ok and not report.warnings
    assert report.checked == len(verify.REQUIRED_FILES)


def test_require_complete_names_every_missing_file_and_empty_extractor(tmp_path):
    root = folder(tmp_path, families={"text": {"files": 3}, "map": {"files": 0}})
    report = verify.check(root, require_complete=True)
    missing = {e.removesuffix(": required file was not extracted") for e in report.errors if "required file" in e}
    assert missing == verify.REQUIRED_FILES
    empty = [e.split(":")[0] for e in report.errors if "required extractor" in e]
    assert empty == [name for name in FAMILIES if name != "text"]
    assert verify.check(root).ok  # without require_complete the same folder is fine


def test_a_missing_extractor_fails_a_complete_import(tmp_path):
    root = complete(tmp_path, dlc=[])
    edit_manifest(root, lambda m: m["families"]["music"].__setitem__("files", 0))
    assert verify.check(root, require_complete=True).errors == ["music: required extractor produced no files"]


DLC_SKIPS = {
    "portraits": ["Cindered Shadows faces: 700_patch not found"],
    "icons": ["houses/ashen-wolves: no DLC crest"],
    "exe_tables": ["ability icons for the Cindered Shadows abilities: 700_patch atlas is missing"],
    "text": ["Cindered Shadows DLC not found"],
    "map": ["Auxiliary Battle Maps DLC not found"],
}


def test_dlc_skips_are_warnings_when_the_game_has_no_dlc(tmp_path):
    report = verify.check(complete(tmp_path, dlc=[], skipped=DLC_SKIPS), require_complete=True)
    assert report.ok
    assert sorted(report.warnings) == sorted(
        f"{family}: skipped {s}" for family, skips in DLC_SKIPS.items() for s in skips
    )


def test_dlc_skips_are_errors_when_the_game_has_the_dlc(tmp_path):
    root = complete(tmp_path, dlc=["cindered_shadows", "auxiliary_battle_maps"], skipped=DLC_SKIPS)
    report = verify.check(root, require_complete=True)
    assert len(report.errors) == 5 and not report.warnings


def test_each_dlc_only_excuses_its_own_skips(tmp_path):
    root = complete(tmp_path, dlc=["cindered_shadows"], skipped=DLC_SKIPS)
    report = verify.check(root, require_complete=True)
    assert report.warnings == ["map: skipped Auxiliary Battle Maps DLC not found"]
    assert len(report.errors) == 4


def test_other_skips_fail_a_complete_import_and_warn_otherwise(tmp_path):
    root = complete(tmp_path, dlc=[], skipped={"music": ["the Rain theme: file missing"]})
    assert verify.check(root, require_complete=True).errors == ["music: skipped the Rain theme: file missing"]
    report = verify.check(root)
    assert report.ok and report.warnings == ["music: skipped the Rain theme: file missing"]


@pytest.mark.parametrize("skipped", ["one string", [1, 2], {"a": "b"}])
def test_an_invalid_list_of_skips_is_an_error(tmp_path, skipped):
    root = complete(tmp_path, dlc=[])
    edit_manifest(root, lambda m: m["families"]["music"].__setitem__("skipped", skipped))
    assert verify.check(root).errors == ["music: invalid list of skipped assets"]


def test_a_link_out_of_the_folder_is_refused(tmp_path):
    """The ".." rule can't see a symbolic link, so the resolved path must also stay inside the folder."""
    root = folder(tmp_path)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "b.json").write_bytes((root / "data/b.json").read_bytes())
    try:
        (root / "linked").symlink_to(elsewhere, target_is_directory=True)
    except OSError:
        pytest.skip("this system doesn't let a test make symbolic links")
    record = manifest(root)["files"]["data/b.json"]
    edit_manifest(root, lambda m: m["files"].__setitem__("linked/b.json", record))
    assert "linked/b.json: invalid manifest path" in verify.check(root).errors
