"""Estimated chance of getting through the turn in progress without losing the battle.

With every unit's position and combat numbers read (Battle.threats, gamemem/threat.py), 1 - outlook is the chance the
battle is lost before your next turn: that a unit whose loss loses it (Byleth, a house leader) falls to what the other
armies can bring against it. Each threat counts the most units that can reach it (walked through terrain, one to each
free tile around it), and every way their attacks can go (true Hit against Avo, Crit, doubling, the unit's counter).
A unit that can't take enough damage to fall costs nothing, however many can reach it; units whose loss doesn't lose
the battle are listed but don't move the chance. It's worked out at the start of the battle and when your phase ends,
with your army where it stands and every other unit still to act, and holds in between (Battle.outlook_at): moving
units around during your phase doesn't change it.

Without those numbers (older battles, positions not read) it falls back to a transparent heuristic: a few factors
added up and squashed into 3-97% with a logistic curve.

Each factor is reported with how many percentage points it moves the estimate, so the page can show why.

Units at risk of falling weigh the most: one whose loss loses the battle (Byleth, a house leader) takes the estimate
near the bottom; others cost less, since the battle goes on without them.

The estimate compares how healthy both sides are (the average share of HP left, unit by unit, so a big unit doesn't
outweigh the rest). It also accounts for progress, losses and level-ups.
"""

from __future__ import annotations

import heapq
import math

from .battle import CRITICAL, FOES, Battle

BASE = 0.6  # the player usually wins: a battle starts in their favour
PROGRESS_WEIGHT = 2.5
LOSS_WEIGHT = 2.5
LEVEL_UP_WEIGHT = 0.05
LEVEL_UP_CAP = 0.4
HEALTH_WEIGHT = 3.0
CRITICAL_WEIGHT = 6.0  # enough to take any battle to the bottom of the scale

# Units at risk of falling: low on HP with other units in reach. One whose loss loses the battle (CRITICAL) weighs
# almost as much as having lost it; the others cost less, since the battle goes on without them.
# "In reach" is walked, not measured: another unit reaches one of yours when it can move (its own movement,
# EnemyStats.movement, through terrain and past its own side, never through yours) to a free tile from which its weapon
# hits it (melee 1, bows 2, magic 1-2).
# A unit boxed in by others can't be hit by melee at all.
MOVE = 5  # where a unit's movement wasn't read (older battles): most units move 4-6
WEAPON_RANGE = {"bow": (2, 2), "reason": (1, 2), "faith": (1, 2), "dark": (1, 2)}  # anything else: (1, 1)
# On foot (the Fire Emblem Wiki's Three Houses terrain table, infantry; gamemem/threat.py has every kind of unit).
MOVE_COST = {"Forest": 2, "Sand": 2, "Shoal / snow": 2, "Thicket": 2}
DANGER_HP = 0.35  # share of max HP: in danger with another unit in reach
EXPOSED_HP = 0.6  # exposed with another unit in reach
CROWD = 3  # exposed whatever its HP with this many in reach
RISK_WEIGHT = {(True, "danger"): 4.0, (True, "exposed"): 1.8, (False, "danger"): 0.7, (False, "exposed"): 0.3}
RISK_CAP = 2.0  # the most units that aren't critical can take off together

# Where the turn stands changes how much exposure costs. On the player phase a unit that has acted is stuck where it
# stands, so its risk counts in full; one still to act can step back, so it counts for PENDING of it. The more units
# have acted, the more of the army is committed and the lower the outlook goes. On the enemy phase only the units that
# haven't acted yet can still strike (the risk is recomputed from them alone), so the outlook climbs back as they pass
# up the chance to hit what was left exposed. At the start of the enemy phase every unit weighs in full.
PENDING = 0.35

LOW, HIGH = 0.03, 0.97

# Units on your side never threaten yours: units of your own not in the roster yet (the house leaders in the prologue),
# allies, and objects (breakable walls).
FRIENDLY = frozenset({"player", "ally", "object"})


def _chance(score: float) -> float:
    return min(HIGH, max(LOW, 1 / (1 + math.exp(-score))))


def _costs(battle: Battle) -> tuple[int, int, dict[tuple[int, int], int] | None]:
    """The map's size and, with its terrain known, what entering each tile costs on foot (impassable tiles left out)."""
    if not battle.terrain:
        return battle.map_w or 32, battle.map_h or 32, None
    costs: dict[tuple[int, int], int] = {}
    for y, row in enumerate(battle.terrain):
        for x, tile_id in enumerate(row):
            t = battle.terrain_tiles.get(tile_id)
            if t is None:
                costs[x, y] = 1
            elif t.enter == "all":
                costs[x, y] = MOVE_COST.get(t.effect, 1)
    return max((len(r) for r in battle.terrain), default=0), len(battle.terrain), costs


def turn_phase(battle: Battle) -> tuple[int | None, set[str]]:
    """(phase of the turn in progress: 0 player, 1 enemy, None when unknown, the other units ("e:<slot>") that have
    already acted this enemy phase), from the action log."""
    phase, spent = None, set()
    for entry in battle.log:
        if entry.turn is not None and battle.turn is not None and entry.turn < battle.turn:
            continue
        if entry.kind == "phase":
            phase, spent = entry.phase, set()
        elif phase == 1 and entry.phase == 1 and entry.actor_id and entry.actor_id.startswith("e:"):
            spent.add(entry.actor_id)
    return phase, spent


def _threats(battle: Battle, spent: set[str] | None = None) -> dict[tuple[int, int], int] | None:
    """How many other units can reach each tile with an attack this enemy phase (None: positions not read). Units in
    `spent` have already acted this phase and don't count. Units in the fog of war (EnemyStats.fogged) can't be seen,
    so they don't count either: with only those left, nothing visible is in reach."""
    spent = spent or set()
    if any(e.fogged and e.on_map for e in battle.enemy_stats.values()) and not any(
        e.on_map and not e.fogged and e.side not in FRIENDLY for e in battle.enemy_stats.values()
    ):
        return {}
    others = [
        e
        for e in battle.enemy_stats.values()
        if e.on_map and not e.fogged and e.x is not None and e.y is not None and (e.hp is None or e.hp > 0)
        and f"e:{e.slot}" not in spent and e.side not in FRIENDLY
    ]
    if not others:
        return None
    w, h, costs = _costs(battle)
    mine = {
        (u.x, u.y)
        for u in battle.units
        if u.on_map and u.x is not None and u.y is not None and (u.hp is None or u.hp > 0)
    }
    theirs = {(e.x, e.y) for e in others}
    hits: dict[tuple[int, int], int] = {}
    for e in others:
        start = (e.x, e.y)
        mv = MOVE if e.movement is None else e.movement
        best = {start: 0}
        todo = [(0, start)]
        while todo:
            spent, (x, y) = heapq.heappop(todo)
            if spent > best.get((x, y), mv + 1):
                continue
            for nxt in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if not (0 <= nxt[0] < w and 0 <= nxt[1] < h) or nxt in mine:
                    continue
                step = 1 if costs is None else costs.get(nxt)
                if step is None or spent + step > mv or spent + step >= best.get(nxt, mv + 1):
                    continue
                best[nxt] = spent + step
                heapq.heappush(todo, (spent + step, nxt))
        lo, hi = WEAPON_RANGE.get(e.weapon, (1, 1))
        reached: set[tuple[int, int]] = set()
        for x, y in best:
            if (x, y) != start and (x, y) in theirs:
                continue  # it can pass its own side but not stop on them
            for dx in range(-hi, hi + 1):
                for dy in range(-hi, hi + 1):
                    if lo <= abs(dx) + abs(dy) <= hi:
                        reached.add((x + dx, y + dy))
        for tile in reached:
            hits[tile] = hits.get(tile, 0) + 1
    return hits


def at_risk(battle: Battle) -> list[dict]:
    """Army units on the map that could fall: {"key", "name", "hp", "max_hp", "near", "level", "critical"}, most at
    risk first. `level` is "danger" or "exposed"; `near` is how many other units are in reach (None: positions not
    read, judged by HP alone)."""
    phase, spent = turn_phase(battle)
    threats = _threats(battle, spent)
    if threats is None and spent and any(e.on_map for e in battle.enemy_stats.values()):
        threats = {}  # every unit on the map has acted: nothing is left to strike
    full = _threats(battle) if spent else threats  # reach as the phase began, to see how much of it is left
    out = []
    for u in battle.units:
        max_hp = u.now.get("hp", 0)
        if not u.on_map or u.hp is None or u.hp <= 0 or not max_hp:
            continue
        share = u.hp / max_hp
        near = threats.get((u.x, u.y), 0) if u.x is not None and u.y is not None and threats is not None else None
        threatened = near is None or near > 0
        began = full.get((u.x, u.y), 0) if full is not None and u.x is not None and u.y is not None else 0
        left = 1.0 if not spent or not began or near is None else min(1.0, near / began)
        if threatened and share <= DANGER_HP:
            level = "danger"
        elif (threatened and share <= EXPOSED_HP) or (near or 0) >= CROWD:
            level = "exposed"
        else:
            continue
        out.append(
            {
                "key": u.key,
                "name": u.name,
                "hp": u.hp,
                "max_hp": max_hp,
                "near": near,
                "level": level,
                "critical": u.key in CRITICAL,
                "pending": phase == 0 and u.acted is False,  # can still move out of reach
                "phase": phase,
                "left": round(left, 2),  # enemy phase: share of the reach on it at the phase's start still to act
            }
        )
    return sorted(out, key=lambda r: (not r["critical"], r["level"] != "danger", r["hp"] / r["max_hp"]))


def _weight(r: dict) -> float:
    """How much of its risk counts now: a unit that can still step back counts for PENDING of it."""
    return (PENDING if r["pending"] else 1.0) * r["left"]


def _risk_text(r: dict) -> str:
    """"Dimitri 8/28 HP, 2 enemies in reach, can still move"."""
    near = "" if r["near"] is None else f", {r['near']} {'enemy' if r['near'] == 1 else 'enemies'} in reach"
    wait = ", can still move" if r["pending"] else ""
    return f"{r['name']} {r['hp']}/{r['max_hp']} HP{near}{wait}"


def _mean(shares: list[float]) -> float | None:
    return sum(shares) / len(shares) if shares else None


def health(battle: Battle) -> tuple[float | None, float | None]:
    """(your side, the enemies): the average share of max HP each unit still standing on the map has left. Your side is
    the army and your units outside the roster (the house leaders in the prologue); the enemies include a third army.
    Allies and objects count for neither. None for a side whose HP isn't read."""
    mine = [u.hp / u.now["hp"] for u in battle.units if u.on_map and u.hp is not None and u.hp > 0 and u.now.get("hp")]
    mine += [e.hp / e.max_hp for e in battle.enemy_stats.values() if e.side == "player" and e.on_map and e.hp and e.max_hp]
    theirs = [e.hp / e.max_hp for e in battle.enemy_stats.values() if e.side in FOES and e.on_map and e.hp and e.max_hp]
    return _mean(mine), _mean(theirs)


def progress(battle: Battle) -> tuple[int, int]:
    """(enemies down, enemies faced): the enemy and third-army units that have been on the map (reinforcements still to
    come aren't faced yet), and how many of them are no longer standing. From the battle's own totals when its units
    aren't tracked one by one."""
    faced = [
        e for e in battle.enemy_stats.values()
        if e.side in FOES and (e.on_map or e.left or e.defeated_by or (e.hp is not None and e.hp <= 0))
    ]
    if not faced:
        return max(0, battle.enemies_start - battle.enemies_now), battle.enemies_start
    standing = sum(1 for e in faced if e.on_map and not e.defeated_by and (e.hp is None or e.hp > 0))
    return len(faced) - standing, len(faced)


def _timing(battle: Battle) -> str:
    """Where the turn stands, for the risk factors' explanation."""
    phase, spent = turn_phase(battle)
    if phase == 0:
        known = [u for u in battle.units if u.on_map and u.acted is not None]
        if known:
            return f" · {sum(1 for u in known if u.acted)} of {len(known)} units acted"
    elif phase == 1:
        left = sum(1 for e in battle.enemy_stats.values() if e.on_map and e.side not in FRIENDLY and f"e:{e.slot}" not in spent)
        return f" · Enemy Phase, {left} still to act"
    return ""


def factors(battle: Battle) -> list[tuple[str, float, str]]:
    """(label, score contribution, explanation) for each factor that applies."""
    out: list[tuple[str, float, str]] = []
    mine, theirs = health(battle)
    if mine is not None and theirs is not None:
        out.append(
            (
                "Health",
                HEALTH_WEIGHT * (mine - theirs),
                f"Your Units {mine:.0%} HP, Enemy Units {theirs:.0%}",
            )
        )
    gone, faced = progress(battle)
    if faced and gone:
        out.append(("Progress", PROGRESS_WEIGHT * gone / faced, f"{gone} of {faced} enemies down"))
    deployed = len(battle.units)
    lost = sum(1 for u in battle.units if u.fell)
    critical = [u.name for u in battle.units if not u.on_map and u.key in CRITICAL]
    if critical:
        out.append(
            ("Defeat", -CRITICAL_WEIGHT, f"{' and '.join(critical)} {'is' if len(critical) == 1 else 'are'} out: that loses the battle")
        )
    risks = at_risk(battle)
    leaders = [r for r in risks if r["critical"]]
    if leaders:
        score = sum(RISK_WEIGHT[True, r["level"]] * _weight(r) for r in leaders)
        out.append(
            (
                "Defeat risk",
                -score,
                f"{'; '.join(_risk_text(r) for r in leaders)}{_timing(battle)}",
            )
        )
    rest = [r for r in risks if not r["critical"]]
    if rest:
        score = min(RISK_CAP, sum(RISK_WEIGHT[False, r["level"]] * _weight(r) for r in rest))
        out.append(("At risk", -score, "; ".join(_risk_text(r) for r in rest) + _timing(battle)))
    if deployed and lost:
        out.append(("Losses", -LOSS_WEIGHT * lost / deployed, f"{lost} of {deployed} of your units lost"))
    if battle.level_ups:
        out.append(
            (
                "Momentum",
                min(LEVEL_UP_CAP, LEVEL_UP_WEIGHT * battle.level_ups),
                f"{battle.level_ups} level-up{'s' if battle.level_ups != 1 else ''}",
            )
        )
    return out


TURN_LOW, TURN_HIGH = 0.01, 0.99


def turn_risks(battle: Battle) -> list[dict] | None:
    """Your units on the map that could fall before your next turn, from Battle.threats (None without it): at_risk()'s
    fields plus "death" (chance it falls where it stands) and "max_damage"."""
    if not battle.threats:
        return None
    phase, _ = turn_phase(battle)
    out = []
    for u in battle.units:
        threat = battle.threats.get(u.key)
        max_hp = u.now.get("hp", 0)
        if threat is None or not u.on_map or u.hp is None or u.hp <= 0 or not max_hp or threat.death <= 0:
            continue
        out.append(
            {
                "key": u.key,
                "name": u.name,
                "hp": u.hp,
                "max_hp": max_hp,
                "near": len(threat.attackers),
                "level": "danger" if threat.death >= DANGER_DEATH else "exposed",
                "critical": u.key in CRITICAL,
                "pending": False,
                "phase": phase,
                "left": 1.0,
                "death": threat.death,
                "max_damage": threat.max_damage,
            }
        )
    return sorted(out, key=lambda r: (not r["critical"], -r["death"]))


DANGER_DEATH = 0.25  # chance to fall from which a unit is in danger rather than exposed


def _death_text(r: dict) -> str:
    """"Byleth 18/30 HP, 3 enemies can strike (up to 42 damage), 34% to fall"."""
    n = r["near"]
    return (
        f"{r['name']} {r['hp']}/{r['max_hp']} HP, {n} {'enemy' if n == 1 else 'enemies'} can strike "
        f"(up to {r['max_damage']} damage), {r['death']:.0%} to fall"
    )


def _turn_outlook(battle: Battle, risks: list[dict]) -> dict:
    critical = [u.name for u in battle.units if not u.on_map and u.key in CRITICAL and u.fell]
    leaders = [r for r in risks if r["critical"]]
    survive = 0.0 if critical else 1.0
    for r in leaders:
        survive *= 1 - r["death"]
    chance = min(TURN_HIGH, max(TURN_LOW, survive))
    factors = []
    if critical:
        factors.append(
            {"label": "Defeat", "points": round((chance - TURN_HIGH) * 100, 1),
             "detail": f"{' and '.join(critical)} {'is' if len(critical) == 1 else 'are'} out: that loses the battle"}
        )
    for r in leaders:
        # What this unit's risk takes off, the others' kept (unclamped, so each shows even at the bottom of the scale).
        without = 0.0 if critical else survive / max(1e-9, 1 - r["death"])
        factors.append({"label": "Defeat risk", "points": round((survive - without) * 100, 1), "detail": _death_text(r)})
    if not critical and not leaders:
        factors.append({"label": "Safe", "points": 0.0, "detail": _safe_text(battle)})
    rest = [r for r in risks if not r["critical"]]
    if rest:
        factors.append({"label": "At risk", "points": 0.0, "detail": "; ".join(_death_text(r) for r in rest) + " · losing them doesn't lose the battle"})
    return {"chance": round(chance, 3), "confidence": "high", "factors": factors, "at_risk": risks}


def _safe_text(battle: Battle) -> str:
    """Why no unit whose loss loses the battle can fall this turn: "No enemy can bring down Byleth or a house leader
    before your next turn: Byleth could take up to 18 of 27 HP (2 enemies), Edelgard is out of reach"."""
    parts = []
    for u in battle.units:
        threat = battle.threats.get(u.key)
        if u.key not in CRITICAL or not u.on_map or threat is None or u.hp is None:
            continue
        n = len(threat.attackers)
        if n:
            parts.append(f"{u.name} could take up to {threat.max_damage} of {u.hp} HP ({n} {'enemy' if n == 1 else 'enemies'})")
        else:
            parts.append(f"{u.name} is out of reach")
    head = "No enemy can bring down Byleth or a house leader before your next turn"
    return f"{head}: {', '.join(parts)}" if parts else head


def outlook(battle: Battle) -> dict:
    """{"chance": 0-1, "confidence": "low" | "medium", "factors": [{"label", "points", "detail"}], "at_risk": [...]}.

    `points` is how much the factor moves the chance, in percentage points (with every other factor kept). Once worked
    out by the tracker (Battle.outlook_at), that holds until the next time it's worked out."""
    if battle.outlook_at is not None:
        return battle.outlook_at
    risks = turn_risks(battle)
    if risks is not None:
        return _turn_outlook(battle, risks)
    parts = factors(battle)
    total = BASE + sum(score for _, score, _ in parts)
    chance = _chance(total)
    return {
        "chance": round(chance, 3),
        # Without current HP the estimate can't see how hurt either side is.
        "confidence": "medium" if None not in health(battle) else "low",
        "factors": [
            {"label": label, "points": round((chance - _chance(total - score)) * 100, 1), "detail": detail}
            for label, score, detail in parts
        ],
        "at_risk": at_risk(battle),
    }
