"""Pure inference of a playthrough's house/route from explicit evidence."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

from .battle import Battle, BattleUnitStats
from .units import Unit

if TYPE_CHECKING:
    from .runs import Run


@dataclass(frozen=True)
class RouteReference:
    scenario_routes: Mapping[int, str]
    # The Part II lords' classes as the import names them in the game's language, lower case.
    part_two_classes: frozenset[str] = frozenset()


# The students by the game's character ID (2 Edelgard to 25 Leonie): their names are in the game's language.
STUDENTS = dict(enumerate((
    "edelgard", "dimitri", "claude", "hubert", "ferdinand", "linhardt", "caspar", "bernadetta", "dorothea", "petra",
    "dedue", "felix", "ashe", "sylvain", "mercedes", "annette", "ingrid",
    "lorenz", "raphael", "ignatz", "lysithea", "marianne", "hilda", "leonie",
), start=2))


HOUSES = {
    "black-eagles": {"edelgard", "hubert", "ferdinand", "linhardt", "caspar", "bernadetta", "dorothea", "petra"},
    "blue-lions": {"dimitri", "dedue", "felix", "ashe", "sylvain", "mercedes", "annette", "ingrid"},
    "golden-deer": {"claude", "lorenz", "raphael", "ignatz", "lysithea", "marianne", "hilda", "leonie"},
}
LORDS = {"edelgard": ("black-eagles", "cf"), "dimitri": ("blue-lions", "am"), "claude": ("golden-deer", "vw")}
PART_TWO_CLASSES = {"armored lord", "emperor", "high lord", "great lord", "wyvern master", "barbarossa"}
# The same by the game's class ID, in the order Barbarossa, Emperor, Great Lord, Armored Lord, High Lord, Wyvern Master.
PART_TWO_CLASS_IDS = frozenset({17, 40, 44, 56, 57, 58})


def _key(unit: Unit | BattleUnitStats, fallback: str = "") -> str:
    character = unit.character if isinstance(unit, BattleUnitStats) else unit.game_id
    words = unit.name.lower().split()
    return STUDENTS.get(character) or (words[0] if words else getattr(unit, "key", fallback).lower())


def _late(unit: Unit | BattleUnitStats, reference: RouteReference) -> bool:
    """Whether the unit is in a class only a Part II lord has: by its ID, or by name where none was kept (the roster)."""
    if isinstance(unit, BattleUnitStats) and unit.class_id is not None:
        return unit.class_id in PART_TWO_CLASS_IDS
    name = unit.class_name.lower()
    return name in PART_TWO_CLASSES or name in reference.part_two_classes


def _house(keys: set[str]) -> str | None:
    lords = [house for lord, (house, _) in LORDS.items() if lord in keys]
    if len(lords) == 1:
        return lords[0]
    counts = Counter({house: len(students & keys) for house, students in HOUSES.items()})
    best = counts.most_common(2)
    return best[0][0] if best[0][1] > best[1][1] else None


def route_of(run: Run | None, battles: list[Battle], reference: RouteReference) -> str | None:
    """Part I house, Part II route (cf/ss/am/vw), or None when evidence is insufficient."""
    # Saved battles are chronological; a currently active battle is appended by the store.
    for battle in reversed(battles):
        if battle.scenario in reference.scenario_routes:
            return reference.scenario_routes[battle.scenario]
    roster = {_key(u, key) for key, u in run.units.items()} if run else set()
    part_two = [b for b in battles if b.scenario is not None and 13 <= b.scenario <= 37]
    late_class = any(_late(u, reference) for b in battles for u in b.units if not u.guest)
    late_roster = run is not None and any(_late(u, reference) for u in run.units.values())
    if part_two or late_class or late_roster:
        late_keys = {_key(u) for b in part_two for u in b.units if not u.guest}
        # On auxiliary battles a lord's exclusive class also establishes Part II.
        late_keys |= {_key(u) for b in battles for u in b.units if not u.guest and _late(u, reference)}
        if late_roster:
            late_keys |= {_key(u, key) for key, u in run.units.items() if _late(u, reference)}
        routes = {route for lord, (_, route) in LORDS.items() if lord in late_keys}
        if len(routes) == 1:
            return routes.pop()
        if not routes and _house(roster | late_keys) == "black-eagles" and "edelgard" not in late_keys:
            return "ss"
        return None
    keys = roster | {_key(u) for b in battles for u in b.units if not u.guest}
    return _house(keys)
