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
