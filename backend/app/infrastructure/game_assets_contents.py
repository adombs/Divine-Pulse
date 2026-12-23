"""What an import holds, part by part, for Settings → Game files.

Read from the manifest's file list (and the music table, for the Thunder versions), so an import made by an older
version of the importer shows what it lacks without reprocessing anything.
"""

from __future__ import annotations

from collections.abc import Iterable

from ..domain.settings import GAME_LANGUAGES

# (id, name, files that must all be listed, prefixes of which one file must be listed)
_PARTS: tuple[tuple[str, str, tuple[str, ...], tuple[str, ...]], ...] = (
    ("characters", "Characters and classes", ("data/characters.json", "data/classes.json"), ()),
    ("items", "Items and battalions", ("data/weapons.json", "data/items.json", "data/battalions.json"), ()),
    ("portraits", "Portraits", (), ("images/portraits/",)),
    ("icons", "Icons", (), ("images/icons/",)),
    ("map", "Map art", ("data/terrain.json",), ("images/map/",)),
    ("gifts", "Gifts and meals", ("data/gifts.json", "data/meals.json"), ()),
)


def _count(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


def import_contents(files: Iterable[str], music: dict | None) -> list[dict]:
    """Each part of an import: {id, name, present, detail}. music is data/music.json, or None when absent."""
    listed = set(files)
    parts = []
    for part_id, name, required, prefixes in _PARTS:
        count = sum(1 for rel in listed if rel.startswith(prefixes)) if prefixes else 0
        present = all(rel in listed for rel in required) and (count > 0 or not prefixes)
        detail = _count(count, "image") if prefixes and present else None
        parts.append({"id": part_id, "name": name, "present": present, "detail": detail})
    tracks = music.get("tracks") if isinstance(music, dict) else None
    tracks = [track for track in tracks if isinstance(track, dict)] if isinstance(tracks, list) else []
    parts.append({"id": "music", "name": "Music", "present": bool(tracks),
                  "detail": _count(len(tracks), "theme") if tracks else None})
    thunder = sum(1 for track in tracks if isinstance(track.get("thunder"), dict))
    parts.append({"id": "thunder", "name": "Thunder music", "present": thunder > 0,
                  "detail": _count(thunder, "theme") if thunder else None})
    languages = [code for code in GAME_LANGUAGES if f"text/{code}.json" in listed]
    parts.append({"id": "languages", "name": "Text languages", "present": bool(languages),
                  "detail": f"{len(languages)} of {len(GAME_LANGUAGES)}" if languages else None})
    return parts


# Which part a finding of Check files belongs to, by the start of the file it names (the first that fits); the
# importer's own names ("music: skipped ...") count too.
_PART_OF: tuple[tuple[str, str], ...] = (
    ("images/portraits/", "portraits"), ("data/portraits.json", "portraits"), ("portraits", "portraits"),
    ("images/icons/", "icons"), ("images/houses/", "icons"), ("data/icons.json", "icons"), ("data/exe/", "icons"),
    ("icons", "icons"), ("exe_tables", "icons"),
    ("images/map/", "map"), ("data/maps.json", "map"), ("data/terrain.json", "map"),
    ("data/minimap-terrain.json", "map"), ("data/class-sprites.json", "map"), ("map", "map"),
    ("data/weapons.json", "items"), ("data/items.json", "items"), ("data/equipment.json", "items"),
    ("data/battalions.json", "items"),
    ("data/gifts.json", "gifts"), ("data/meals.json", "gifts"),
    ("audio/", "music"), ("data/music.json", "music"), ("music", "music"),
    ("text", "languages"),
    ("data", "characters"),  # the other tables: characters, classes, abilities, arts, spells, supports
)
_CHECK_NAMES = {**{part_id: name for part_id, name, _, _ in _PARTS}, "music": "Music", "languages": "Text languages",
                "other": "Other files"}
MAX_LISTED = 20


def check_parts(errors: Iterable[str], warnings: Iterable[str]) -> list[dict]:
    """What Check files found, by the parts above: {id, name, errors, warnings, items}, the parts with something found
    only. errors and warnings are counts, items the first findings, errors first."""
    found: dict[str, dict] = {}
    for kind, messages in (("errors", errors), ("warnings", warnings)):
        for message in messages:
            named = message.partition(": ")[0]
            part_id = next((part for start, part in _PART_OF if named.startswith(start)), "other")
            part = found.setdefault(part_id, {"id": part_id, "name": _CHECK_NAMES[part_id], "errors": 0, "warnings": 0, "items": []})
            part[kind] += 1
            if len(part["items"]) < MAX_LISTED:
                part["items"].append(message)
    return [found[part_id] for part_id in _CHECK_NAMES if part_id in found]
