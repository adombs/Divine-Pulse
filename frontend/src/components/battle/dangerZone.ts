/**
 * Enemy danger zones on the battle map: every tile another unit could move to or attack on its next phase, as the
 * game's own danger zones show them. Which zones to show is the game's (gamemem/danger.py: its Danger Area and the
 * enemies marked with A); this works out the tiles. Pure: the Minimap only shades what this returns.
 *
 * Each unit that isn't on your side walks as far as its movement goes (EnemyStats.movement as last read; MOVE where it
 * wasn't), paying each tile's cost for how it moves (on foot, thieves, cavalry, mages, fliers, monsters: the same table
 * as the outlook's gamemem/threat.py), past its own side but never through yours or a third army's, and can't end on a
 * tile another unit holds. Its weapon reaches only from tiles it can get to that way (melee 1, bows 2, magic 1-2): a
 * tile near it but behind a wall is out of reach when the way around is longer than its movement.
 *
 * Covered: weapons and magic. Not covered: combat arts and gambits that change range, Canto, and skills that add
 * movement; this is what each unit could reach, not what the enemy AI will do (some hold their ground).
 */
import type { Battle, TerrainTile } from "../../api";
import type { Board, Piece } from "./map";

/** Where a unit's movement wasn't read (older battles): most units move 4-6. */
export const MOVE = 5;

/** What a weapon reaches, by kind: [nearest, farthest]. Anything else: [1, 1]. */
export const WEAPON_RANGE: Record<string, [number, number]> = { bow: [2, 2], reason: [1, 2], faith: [1, 2], dark: [1, 2] };

const INFANTRY = 0, THIEF = 1, CAVALRY = 2, MAGE = 3, FLIER = 4, MONSTER = 5;

/** What entering a tile costs, by its movement group and how the unit moves (null: can't). gamemem/threat.py's table. */
const MOVE_COST: Record<string, (number | null)[]> = {
  Normal: [1, 1, 1, 1, 1, 1],
  Special: [1, 1, 1, 1, 1, 1],
  Forest: [2, 1, 3, 2, 1, 2],
  Thicket: [2, 1, 4, 1, 1, 2],
  Sand: [2, 2, 4, 1, 1, 2],
  "Shoal / snow": [2, 2, 3, 2, 1, 2],
  Wasteland: [1, 1, 2, 1, 1, 1],
  "Swamp / flames / crater": [1, 1, 2, 1, 1, 1],
  Stairs: [1, 1, 3, 1, 1, null],
};

/** Classes by how they move (armored classes and anything not listed move on foot). */
const MOVE_CLASSES: [number, Set<string>][] = [
  [FLIER, new Set(["Pegasus Knight", "Falcon Knight", "Wyvern Rider", "Wyvern Lord", "Griffon Knight", "Dark Flier", "Wyvern Master"])],
  [THIEF, new Set(["Assassin", "Brawler", "Grappler", "Thief", "Trickster"])],
  [CAVALRY, new Set(["Bow Knight", "Cavalier", "Dark Knight", "Death Knight", "Great Knight", "Holy Knight", "Paladin", "Valkyrie"])],
  [MAGE, new Set(["Agastya", "Bishop", "Dark Bishop", "Dark Mage", "Gremory", "Mage", "Monk", "Priest", "Verrat", "War Cleric", "War Monk", "Warlock"])],
  [MONSTER, new Set([
    "Altered Demonic Beast", "Altered Golem", "Black Beast", "Demonic Beast", "Exp. Demonic Beast", "Giant Demonic Beast",
    "Golem", "Guardian Golem", "Hegemon Husk", "Lord of the Desert", "Lord of the Lake", "The Immaculate One", "Titanus",
    "Umbral Beast", "Wandering Beast", "Wild Demonic Beast", "Giant Wolf", "Giant Crawler",
  ])],
];

/** Sides that never threaten yours: your units outside the roster, allies, and objects (breakable walls). */
const FRIENDLY = new Set(["player", "ally", "object"]);

export function moveKind(className: string): number {
  return MOVE_CLASSES.find(([, names]) => names.has(className))?.[0] ?? INFANTRY;
}

/** What entering a tile costs a unit that moves as `kind` (null: it can't). */
function cost(tile: TerrainTile | undefined, kind: number): number | null {
  if (!tile) return 1;
  if (tile.enter === "none" || (tile.enter === "fliers" && kind !== FLIER)) return null;
  return (MOVE_COST[tile.effect] ?? MOVE_COST.Normal)[kind];
}

const key = (x: number, y: number) => `${x},${y}`;

/** The tiles each other unit could attack next phase, by piece id ("e:<slot>"). Units on your side, fallen ones and
 * those with nothing to fight with aren't in it. */
export function dangerZones(board: Board, battle: Pick<Battle, "enemy_stats">): Map<string, Set<string>> {
  const { w, h, terrain, tiles } = board;
  const standing = board.pieces.filter((p) => !p.down);
  // Which side a unit fights for: yours (your army, allies, objects) or the side the game read for it.
  const sideOf = (p: Piece): string => {
    if (p.army || p.object) return "player";
    const side = battle.enemy_stats?.[Number(p.id.slice(2))]?.side ?? "enemy";
    return FRIENDLY.has(side) ? "player" : side;
  };
  const hostile = (p: Piece) => sideOf(p) !== "player";
  const tilesOf = (p: Piece) => {
    const out: [number, number][] = [];
    for (let dx = 0; dx < p.span; dx++) for (let dy = 0; dy < p.span; dy++) out.push([p.x + dx, p.y + dy]);
    return out;
  };
  // A unit passes through its own side's units but not another side's (yours, or a third army's); it can't end on any
  // tile another unit holds.
  const holder = new Map<string, string>();
  for (const p of standing) for (const [x, y] of tilesOf(p)) holder.set(key(x, y), sideOf(p));
  const taken = new Set(holder.keys());
  const zones = new Map<string, Set<string>>();
  for (const p of standing) {
    if (!hostile(p) || !p.weapon) continue;
    const stats = battle.enemy_stats?.[Number(p.id.slice(2))];
    const mv = stats?.movement ?? MOVE;
    const kind = moveKind(p.class_name);
    const side = sideOf(p);
    const blocks = (k: string) => { const s = holder.get(k); return s !== undefined && s !== side; };
    const start = key(p.x, p.y);
    const best = new Map<string, number>([[start, 0]]);
    // Costs are small (1-4) and maps 32 x 32 at most: a sorted list is plenty.
    let todo: [number, number, number][] = [[0, p.x, p.y]];
    while (todo.length) {
      const [spent, x, y] = todo.shift()!;
      if (spent > (best.get(key(x, y)) ?? mv + 1)) continue;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx + p.span > w || ny + p.span > h) continue;
        // A unit that takes more than one tile needs every tile it would cover to be open.
        let step: number | null = 0;
        for (let dx = 0; dx < p.span && step !== null; dx++) {
          for (let dy = 0; dy < p.span && step !== null; dy++) {
            const tx = nx + dx, ty = ny + dy;
            if (blocks(key(tx, ty))) step = null;
            else {
              const c = cost(terrain ? tiles[String(terrain[ty]?.[tx])] : undefined, kind);
              step = c === null ? null : Math.max(step, c);
            }
          }
        }
        if (step === null || spent + step > mv || spent + step >= (best.get(key(nx, ny)) ?? mv + 1)) continue;
        best.set(key(nx, ny), spent + step);
        todo.push([spent + step, nx, ny]);
        todo = todo.sort((a, b) => a[0] - b[0]);
      }
    }
    const own = new Set(tilesOf(p).map(([x, y]) => key(x, y)));
    const [lo, hi] = WEAPON_RANGE[p.weapon] ?? [1, 1];
    const zone = new Set<string>();
    for (const at of best.keys()) {
      const [x, y] = at.split(",").map(Number);
      // The game shades the tiles it can move to as well as those it can strike.
      for (const [tx, ty] of tilesOf({ ...p, x, y })) zone.add(key(tx, ty));
      // It can end where it stands, or on a tile no one else holds (all of them, for a big unit).
      const ends = tilesOf({ ...p, x, y }).every(([tx, ty]) => own.has(key(tx, ty)) || !taken.has(key(tx, ty)));
      if (!ends) continue;
      // Its weapon reaches from any tile it covers.
      for (const [sx, sy] of tilesOf({ ...p, x, y })) {
        for (let dx = -hi; dx <= hi; dx++) {
          for (let dy = -hi; dy <= hi; dy++) {
            const d = Math.abs(dx) + Math.abs(dy);
            const tx = sx + dx, ty = sy + dy;
            if (d >= lo && d <= hi && tx >= 0 && ty >= 0 && tx < w && ty < h) zone.add(key(tx, ty));
          }
        }
      }
    }
    zones.set(p.id, zone);
  }
  return zones;
}

/** The tiles to shade: how many units reach each, from every zone, or only from `only`'s (one unit, or the units
 * picked; an empty set counts as no choice: everyone's). */
export function dangerCells(zones: Map<string, Set<string>>, only?: string | ReadonlySet<string> | null): { x: number; y: number; n: number }[] {
  const keep = typeof only === "string" ? new Set([only]) : only && only.size ? only : null;
  const counts = new Map<string, number>();
  for (const [id, zone] of zones) {
    if (keep && !keep.has(id)) continue;
    for (const t of zone) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts].map(([t, n]) => {
    const [x, y] = t.split(",").map(Number);
    return { x, y, n };
  });
}

/** As in the game (live: its Danger Area and the enemies marked with A; a replay: none), or every enemy's, always. */
export type DangerMode = "game" | "always";
export const DANGER_MODES: readonly DangerMode[] = ["game", "always"];

export interface DangerLayer {
  zones: Map<string, Set<string>>;
  /** Every unit's zone, in purple. */
  all: boolean;
  /** The pieces whose zones are red (marked with A in the game). */
  marked: ReadonlySet<string>;
}

/**
 * Which danger zones the map shades. Live and As in the game: what the game shows (`danger_area`, `danger_marked`).
 * Always: every enemy's, live or at any step of a replay. A replay As in the game shows none: it doesn't know which
 * were on.
 */
export function dangerLayer(board: Board, battle: Pick<Battle, "enemy_stats" | "danger_area" | "danger_marked">, live: boolean, mode: DangerMode): DangerLayer | null {
  const all = mode === "always" || (live && !!battle.danger_area);
  const marked = new Set(live ? (battle.danger_marked ?? []).map((s) => `e:${s}`) : []);
  if (!all && !marked.size) return null;
  return { zones: dangerZones(board, battle), all, marked };
}
