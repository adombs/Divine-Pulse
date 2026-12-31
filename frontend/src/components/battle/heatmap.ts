/**
 * The heatmap of a recorded battle: how many times each tile was stood on, fought on, hurt on or fallen on. Counted
 * from the same frames the replay draws (map.ts `frames`, so a unit hidden in the fog of war is not on a tile it
 * can't be seen on) and the log of the timeline that stands. Pure functions: the map only draws the result.
 */
import type { Battle } from "../../api";
import { type Frame, frames, MAP_SIZE } from "./map";
import { type Item, mergeHits, people } from "./model";
import { mapSpan } from "./unitAppearance";

/** What a tile's count is of. */
export type HeatMetric = "stood" | "fights" | "damage" | "falls";

export const HEAT_METRICS: { metric: HeatMetric; label: string; title: string }[] = [
  { metric: "stood", label: "Time spent", title: "Units standing there at the end of each turn" },
  { metric: "fights", label: "Fights", title: "Fights fought from or at the tile" },
  { metric: "damage", label: "Damage taken", title: "HP lost on the tile" },
  { metric: "falls", label: "Falls", title: "Units that went down on the tile" },
];

/** Whose tiles are counted. */
export type HeatSide = "all" | "player" | "enemy" | "ally" | "third";

export interface HeatOptions {
  metric: HeatMetric;
  side: HeatSide;
  /** Only this unit's ("a:<key>" / "e:<slot>"). */
  unit: string | null;
  /** Only these turns, first and last included (null: all). */
  turns: [number, number] | null;
}

export const DEFAULT_HEAT: HeatOptions = { metric: "stood", side: "all", unit: null, turns: null };

/** The tiles with something counted, and the most any one has. */
export interface Heat {
  cells: { x: number; y: number; n: number }[];
  max: number;
  total: number;
}

/** How many shades the map and its legend use, besides none. */
export const HEAT_LEVELS = 5;

/** A tile's shade, 1 to HEAT_LEVELS (0 for a count of none): the share of the busiest tile, in even steps. */
export function heatLevel(n: number, max: number): number {
  return n <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil((n / max) * HEAT_LEVELS));
}

/** Which army a unit belongs to (null: not a unit, a breakable wall). */
function sideOf(battle: Battle, id: string): Exclude<HeatSide, "all"> | null {
  if (id.startsWith("a:")) return "player";
  const e = people(battle).get(id)?.enemy;
  if (!e) return "enemy";
  return e.side === "object" || e.name === "Breakable Wall" ? null : e.side === "ally" || e.side === "third" ? e.side : "enemy";
}

/** The standing timeline's map: where everyone was after each step of the history, by step. */
function framesByStep(battle: Battle): { step: number; turn: number; frame: Frame }[] {
  const steps = battle.map_steps ?? [];
  const all = frames(steps, battle.map_presence, battle.map_fog);
  return steps.map((s, i) => ({ step: s.step, turn: s.turn, frame: all[i] }));
}

/** The turns the map's history spans (null: it has no history). */
export function heatTurns(battle: Battle): [number, number] | null {
  const turns = (battle.map_steps ?? []).map((s) => s.turn);
  return turns.length ? [Math.min(...turns), Math.max(...turns)] : null;
}

/** The units that were ever seen on the map, to filter to one (a unit never seen is not offered). */
export function heatUnits(battle: Battle): { id: string; name: string; side: Exclude<HeatSide, "all"> }[] {
  const who = people(battle);
  const seen = new Set<string>();
  for (const { frame } of framesByStep(battle)) for (const id of frame.keys()) seen.add(id);
  return [...seen].flatMap((id) => {
    const side = sideOf(battle, id);
    return side ? [{ id, name: who.get(id)?.name ?? "A unit", side }] : [];
  });
}

/** Count the tiles for these options. `items` is the log of the timeline that stands (model.ts `timeline`). */
export function heatCounts(battle: Battle, items: Item[], opts: HeatOptions): Heat {
  const steps = framesByStep(battle);
  const byStep = new Map(steps.map((s) => [s.step, s]));
  const who = people(battle);
  const counts = new Map<string, number>();
  const bump = (x: number, y: number, by = 1) => {
    if (by <= 0 || x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return;
    counts.set(`${x},${y}`, (counts.get(`${x},${y}`) ?? 0) + by);
  };
  const inTurns = (turn: number | null) => !opts.turns || (turn !== null && turn >= opts.turns[0] && turn <= opts.turns[1]);
  const wanted = (id: string) => (opts.unit ? id === opts.unit : true) && (opts.side === "all" || sideOf(battle, id) === opts.side);
  /** Where a unit stood after a step: null when it wasn't on the map then (hidden in the fog of war included). */
  const place = (step: number | null, id: string | null) => {
    const at = step === null || id === null ? undefined : byStep.get(step)?.frame.get(id);
    return at ? { x: at[0], y: at[1] } : null;
  };

  if (opts.metric === "stood") {
    // The tile each unit ended each turn on: the frame after the turn's last step.
    const last = new Map<number, Frame>();
    for (const s of steps) last.set(s.turn, s.frame);
    for (const [turn, frame] of last) {
      if (!inTurns(turn)) continue;
      for (const [id, [x, y, hp]] of frame) {
        if (hp <= 0 || !wanted(id) || sideOf(battle, id) === null) continue;
        const span = mapSpan(who.get(id)?.unit ?? who.get(id)?.enemy);
        for (let dy = 0; dy < span; dy++) for (let dx = 0; dx < span; dx++) bump(x + dx, y + dy);
      }
    }
  } else if (opts.metric === "falls") {
    const seen = new Set<string>();
    for (const i of items) {
      if ((i.kind !== "defeat" && i.kind !== "fell") || !inTurns(i.turn)) continue;
      // A defeat names the one defeated as its target; a fall, the one that fell as its actor.
      const victim = i.kind === "defeat" ? i.target : i.actor;
      const at = place(i.step, victim);
      if (!at || !victim || !wanted(victim) || sideOf(battle, victim) === null || seen.has(`${i.step}|${victim}`)) continue;
      seen.add(`${i.step}|${victim}`);
      bump(at.x, at.y);
    }
  } else {
    const attacks = items.filter((i) => i.kind === "attack" && inTurns(i.turn));
    // A double attack is one fight; damage is counted hit by hit.
    for (const i of opts.metric === "fights" ? mergeHits(attacks) : attacks) {
      for (const [id, hurt] of [[i.target, i.dealt], [i.actor, i.taken]] as const) {
        const at = place(i.step, id);
        if (!at || !id || !wanted(id) || sideOf(battle, id) === null) continue;
        bump(at.x, at.y, opts.metric === "fights" ? 1 : (hurt ?? 0));
      }
    }
  }
  const cells = [...counts].map(([key, n]) => {
    const [x, y] = key.split(",").map(Number);
    return { x, y, n };
  });
  return { cells, max: Math.max(0, ...cells.map((c) => c.n)), total: cells.reduce((sum, c) => sum + c.n, 0) };
}
