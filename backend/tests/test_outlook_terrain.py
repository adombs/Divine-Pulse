"""The outlook's fallback reach on older battles (domain/outlook.py `_costs`, `_threats`): what the terrain costs on foot,
and what a wall stops. Then the threat-based outlook once a unit whose loss loses the battle is down."""

import pytest

from app.battle import Battle, BattleUnitStats, EnemyStats
from app.domain.battle import TerrainTile, UnitThreat
from app.domain.outlook import _costs, _threats, outlook
from test_battle import STATS, T0

PLAIN, FOREST, WALL, FLIERS, UNKNOWN = 0, 1, 2, 3, 99
TILES = {
    PLAIN: TerrainTile(name="Plain", kind="plain"),
    FOREST: TerrainTile(name="Forest", kind="forest", effect="Forest"),
    WALL: TerrainTile(name="Wall", kind="wall", enter="none"),
    FLIERS: TerrainTile(name="Cliff", kind="mountain", effect="Fliers only", enter="fliers"),
}


def mine(key: str, x: int, y: int, **fields) -> BattleUnitStats:
    return BattleUnitStats(key=key, name=key.capitalize(), start_level=5, level=5, start=dict(STATS), now=dict(STATS),
                           hp=20, x=x, y=y, **fields)


def field(rows: list[list[int]], foe_at: tuple[int, int], units: list[BattleUnitStats], movement: int = 2) -> Battle:
    x, y = foe_at
    foe = EnemyStats(slot=9, label="Bandit", x=x, y=y, hp=20, max_hp=20, movement=movement)
    return Battle(id="b", run_id="r", started_at=T0, units=units, enemy_stats={9: foe}, terrain=rows, terrain_tiles=TILES)


def test_terrain_gives_each_tile_its_cost_on_foot():
    b = field([[PLAIN, FOREST, WALL, FLIERS, UNKNOWN]], (0, 0), [])
    w, h, costs = _costs(b)
    assert (w, h) == (5, 1)
    assert costs == {(0, 0): 1, (1, 0): 2, (4, 0): 1}  # walls and fliers-only tiles can't be walked into
    b.terrain = None
    assert _costs(b) == (32, 32, None)  # no terrain: open ground the map's size, or 32 × 32


def test_a_forest_takes_two_moves():
    # A Bandit with 2 moves and a sword: across plain it reaches x = 2 and strikes x = 3; through a forest at x = 1 it
    # only gets that far, and strikes x = 2 at most.
    open_ground = field([[PLAIN] * 6], (0, 0), [mine("byleth", 5, 0)])
    assert _threats(open_ground).get((3, 0)) == 1
    forest = field([[PLAIN, FOREST, PLAIN, PLAIN, PLAIN, PLAIN]], (0, 0), [mine("byleth", 5, 0)])
    reach = _threats(forest)
    assert reach.get((2, 0)) == 1 and (3, 0) not in reach


def test_a_wall_stops_a_path_and_what_lies_behind_is_out_of_reach():
    rows = [
        [PLAIN, PLAIN, WALL, PLAIN],
        [PLAIN, PLAIN, WALL, PLAIN],
        [PLAIN, PLAIN, WALL, PLAIN],
    ]
    b = field(rows, (1, 1), [mine("byleth", 3, 1)], movement=5)
    reach = _threats(b)
    assert reach.get((2, 1)) == 1  # it can strike the wall's tile from beside it
    assert (3, 1) not in reach and (3, 0) not in reach  # but never gets round to Byleth


def test_with_byleth_down_the_battle_is_lost_and_the_outlook_says_so():
    units = [mine("byleth", 1, 1, on_map=False, fell=True), mine("lysithea", 2, 2)]
    b = Battle(id="b", run_id="r", started_at=T0, units=units,
               enemy_stats={9: EnemyStats(slot=9, label="Bandit", x=3, y=2, hp=20, max_hp=20)},
               threats={"lysithea": UnitThreat(attackers=["e:9"], max_damage=30, death=0.5)})
    out = outlook(b)
    assert out["chance"] == pytest.approx(0.01)
    labels = [f["label"] for f in out["factors"]]
    assert labels[0] == "Defeat" and "Safe" not in labels
    assert out["factors"][0]["detail"] == "Byleth is out: that loses the battle"
    assert out["factors"][0]["points"] == pytest.approx(-98)
    assert labels[-1] == "At risk"  # Lysithea is still listed, without moving the chance


@pytest.mark.parametrize("threats", [{}, {"lysithea": UnitThreat(attackers=["e:9"], max_damage=5, death=0.0)}])
def test_a_leader_down_at_0_hp_while_still_on_the_map_loses_the_battle_too(threats):
    byleth = mine("byleth", 1, 1, on_map=True)
    byleth.hp = 0
    b = Battle(id="b", run_id="r", started_at=T0, units=[byleth, mine("lysithea", 2, 2)], threats=threats,
               enemy_stats={9: EnemyStats(slot=9, label="Bandit", x=9, y=9, hp=20, max_hp=20)})
    out = outlook(b)
    assert out["chance"] <= 0.03
    assert "Defeat" in [f["label"] for f in out["factors"]]


def test_a_leader_who_is_an_adjutant_is_not_out():
    byleth = mine("byleth", 1, 1, on_map=False, adjutant_of="lysithea")
    b = Battle(id="b", run_id="r", started_at=T0, units=[byleth, mine("lysithea", 2, 2)],
               enemy_stats={9: EnemyStats(slot=9, label="Bandit", x=9, y=9, hp=20, max_hp=20)})
    assert "Defeat" not in [f["label"] for f in outlook(b)["factors"]]
