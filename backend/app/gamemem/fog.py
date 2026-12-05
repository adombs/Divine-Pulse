"""Fog of war: which tiles the player can see, and which other units are hidden in the fog.

The game keeps no grid of lit tiles that could be found (docs/game-memory.md, "Fog of war"); it is worked out from the
units, as the game draws it. Seen live in The Magdred Ambush, the lit tiles were exactly the tiles within a unit's
sight (counted in steps across and down) of a unit on your side or an ally's:

- every unit sees SIGHT tiles;
- a unit with a lit Torch (status TORCH) sees TORCH_BONUS + the turns its Torch has left (battle.TORCH_TURNS) more:
  +5 on the turn it is lit, then +4 and +3.

Enemies see nothing. Which battles have fog isn't in the game's scenario table either, so FOG_SCENARIOS lists them.
"""

from __future__ import annotations

from collections.abc import Iterable

from ..domain.combat import BattleUnit

# The battles fought in fog (scenario ids, as the game's global keeps them): The Magdred Ambush, and the paralogues
# Falling Short of Heaven, Legend of the Lake and Forgotten Hero.
FOG_SCENARIOS = frozenset({3, 45, 52, 56})
SIGHT = 2
TORCH = 5  # the Torch status (battle.STATUSES)
TORCH_BONUS = 2
SEEING_TEAMS = frozenset({0, 2})  # your side and allies (battle.TEAM)
HIDING_TEAMS = frozenset({1, 3})  # the enemy and a third army


def has_fog(scenario: int | None) -> bool:
    return scenario in FOG_SCENARIOS


def _standing(u: BattleUnit) -> bool:
    return not u.off_map and u.x is not None and u.y is not None and (u.hp is None or u.hp > 0)


def sight(u: BattleUnit) -> int:
    """How far a unit sees, in steps."""
    if TORCH in u.statuses and u.torch_turns:
        return SIGHT + TORCH_BONUS + u.torch_turns
    return SIGHT


def lit_tiles(units: Iterable[BattleUnit]) -> set[tuple[int, int]]:
    """Every tile within sight of a unit on your side or an ally's."""
    lit: set[tuple[int, int]] = set()
    for u in units:
        if u.team not in SEEING_TEAMS or not _standing(u):
            continue
        r = sight(u)
        for dy in range(-r, r + 1):
            span = r - abs(dy)
            for dx in range(-span, span + 1):
                if u.x + dx >= 0 and u.y + dy >= 0:
                    lit.add((u.x + dx, u.y + dy))
    return lit


def fogged(units: Iterable[BattleUnit], scenario: int | None) -> frozenset[int]:
    """The slots of the enemy and third-army units on the map that stand in the fog, where the player can't see them.
    Empty for a battle without fog."""
    if not has_fog(scenario):
        return frozenset()
    units = list(units)
    lit = lit_tiles(units)
    return frozenset(u.slot for u in units if u.team in HIDING_TEAMS and _standing(u) and (u.x, u.y) not in lit)
