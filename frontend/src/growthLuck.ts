/**
 * How lucky a unit's level-ups have been: the stat points the battles gave them next to the points their growth rates
 * said to expect. Pure logic, tested by scripts/test-growth-luck.mjs.
 *
 * The rules it follows (Three Houses): at each level-up every stat rolls once, with a chance of the character's growth
 * plus the growth of the class they are in at that moment. A stat at its cap can't rise. A level-up never comes up empty:
 * we model that as the game rolling again until at least one stat rises, so each stat's real chance is its own chance
 * divided by the chance that anything rises.
 *
 * Gained points come only from the battle's level_up events (the standing timeline: undone branches are not in it).
 * A unit's own `gains` in a battle is end values minus start values, so it also holds stat boosters, items, equipment and
 * buffs, and is not used here.
 *
 * What it leaves out, on purpose: only level-ups in recorded battles are known. Level-ups from instructing, items or
 * the monastery aren't recorded, and neither is where in a battle a class changed; the unit's class at the end of the
 * battle is used for all of its level-ups in it. The cap check uses the on-screen value at the start of the battle,
 * less the class's bonus, so it can be a little off when abilities or gear change that value.
 *
 * Counting level-ups: one level_up event can cover several levels when the game skipped readings, so a battle counts
 * the larger of its level_up events and the unit's level_ups. A battle with level-ups but no level_up events (an older
 * recording) can't be told apart from boosters, so it is left out and reported as skipped.
 */
import type { ValueKey } from "./api.ts";
import type { StatKey } from "./reference/types.ts";
import { canonical } from "./fuzzy.ts";
import { isStoryClass } from "./reference/links.ts";

type Stats = Record<StatKey, number>;
/** The stats that grow, in the game's order (the same list as the reference's STAT_KEYS). */
const STAT_KEYS: readonly StatKey[] = ["hp", "str", "mag", "dex", "spd", "lck", "def", "res", "cha"];

/** What the reference gives for a character and for a class: the numbers the rules use. */
export interface GrowthCharacter { growths: Stats; maxes: Stats }
export interface GrowthClass { growths: Stats; boosts: Stats }

/** The reference lookups the calculation needs. A null answer means the Archive doesn't know the name. */
export interface GrowthLookup {
  /** By name; `id` is the game's character ID when known, which finds Byleth under any name. */
  character: (name: string, id?: number | null) => GrowthCharacter | null;
  classNamed: (name: string) => GrowthClass | null;
}

/** One unit in one battle: the parts of the battle's record the calculation reads. */
export interface LuckUnit {
  key: string;
  name: string;
  class_name: string;
  level_ups: number;
  /** The game's character ID (absent in older recordings). */
  character?: number | null;
  start: Partial<Record<ValueKey, number>>;
}

/** A battle's event: for kind "level_up", the stat changes of that level-up. */
export interface LuckEvent { kind: string; unit: string | null; gains: Partial<Record<ValueKey, number>> }

/** A unit in one battle, with the battle's standing events (any kind; only the unit's level_up events are read). */
export interface LuckEntry { unit: LuckUnit; events: readonly LuckEvent[] }

export interface StatLuck { key: StatKey; actual: number; expected: number }

export interface Luck {
  /** Per stat, in the game's order; only stats that gained or were expected to. */
  stats: StatLuck[];
  actual: number;
  expected: number;
  /** actual - expected: above 0 is lucky. */
  difference: number;
  /** Level-ups counted, and level-ups left out (a class or character the Archive doesn't know or the spoiler setting hides). */
  counted: number;
  skipped: number;
}

/** The game's IDs for Byleth, male and female: the player names them, so a name can't find them in the Archive. */
const BYLETH_IDS: readonly number[] = [0, 1];

/** The Archive's entry for a character met in a battle: Byleth by ID, everyone else by name. */
export function characterNamed<T extends { key?: string; name: string; full_name?: string }>(characters: readonly T[], name: string, id?: number | null): T | undefined {
  const byleth = id != null && BYLETH_IDS.includes(id) ? characters.find((c) => c.key === "byleth") : undefined;
  return byleth ?? characters.find((c) => c.name === name || c.full_name === name);
}

/** A character's and class's growths and stat caps from the reference, with story classes left out unless shown. */
export function growthLookup(
  ref: { characters: (GrowthCharacter & { key?: string; name: string; full_name?: string })[]; classes: (GrowthClass & { name: string })[] } | null,
  showStoryClasses: boolean,
): GrowthLookup {
  const classes = (ref?.classes ?? []).filter((c) => showStoryClasses || !isStoryClass(c.name));
  const byClass = new Map(classes.map((c) => [c.name, c]));
  return {
    character: (name, id) => characterNamed(ref?.characters ?? [], name, id) ?? null,
    classNamed: (name) => {
      if (!showStoryClasses && isStoryClass(name)) return null;
      const known = byClass.has(name) ? name : canonical(name, byClass.keys());
      return known ? byClass.get(known) ?? null : null;
    },
  };
}

/**
 * Each stat's chance (0 to 1) to rise at one level-up. `room` is how many points each stat has left under its cap;
 * a stat with none can't rise. Empty level-ups are rolled again, which raises every other chance.
 */
export function levelUpChances(character: Stats, cls: Stats, room: Partial<Record<StatKey, number>> = {}): Stats {
  const raw = {} as Stats;
  let none = 1;
  for (const k of STAT_KEYS) {
    const open = (room[k] ?? Infinity) > 0;
    raw[k] = open ? Math.min(1, Math.max(0, (character[k] + cls[k]) / 100)) : 0;
    none *= 1 - raw[k];
  }
  const rises = 1 - none;
  const out = {} as Stats;
  for (const k of STAT_KEYS) out[k] = rises > 0 ? raw[k] / rises : 0;
  return out;
}

/** Points expected from `levelUps` level-ups, never more than the room left under the cap. */
export function expectedGains(levelUps: number, character: Stats, cls: Stats, room: Partial<Record<StatKey, number>> = {}): Stats {
  const chance = levelUpChances(character, cls, room);
  const out = {} as Stats;
  for (const k of STAT_KEYS) out[k] = Math.min(levelUps * chance[k], Math.max(0, room[k] ?? Infinity));
  return out;
}

/** Luck over a unit's battles (any order), or null when no level-up could be counted. */
export function growthLuck(entries: readonly LuckEntry[], lookup: GrowthLookup): Luck | null {
  const actual = {} as Stats;
  const expected = {} as Stats;
  for (const k of STAT_KEYS) { actual[k] = 0; expected[k] = 0; }
  let counted = 0;
  let skipped = 0;
  for (const { unit: u, events } of entries) {
    const ups = events.filter((e) => e.kind === "level_up" && e.unit === u.key);
    const levelUps = ups.length ? Math.max(ups.length, u.level_ups) : 0;
    if (u.level_ups > 0 && !ups.length) skipped += u.level_ups;
    if (levelUps <= 0) continue;
    const character = lookup.character(u.name, u.character);
    const cls = lookup.classNamed(u.class_name);
    if (!character || !cls) { skipped += levelUps; continue; }
    const room: Partial<Record<StatKey, number>> = {};
    for (const k of STAT_KEYS) {
      const shown = u.start[k];
      if (shown !== undefined) room[k] = character.maxes[k] - (shown - cls.boosts[k]);
    }
    const gone = expectedGains(levelUps, character.growths, cls.growths, room);
    counted += levelUps;
    for (const k of STAT_KEYS) {
      expected[k] += gone[k];
      for (const e of ups) actual[k] += Math.max(0, e.gains[k] ?? 0);
    }
  }
  if (!counted) return null;
  const stats = STAT_KEYS.filter((k) => actual[k] > 0 || expected[k] > 0).map((key) => ({ key, actual: actual[key], expected: expected[key] }));
  const sum = (list: Stats) => STAT_KEYS.reduce((n, k) => n + list[k], 0);
  return { stats, actual: sum(actual), expected: sum(expected), difference: sum(actual) - sum(expected), counted, skipped };
}

/** Luck for every unit of a run, by unit key. `battles` are the run's finished battles. */
export function luckByUnit(battles: readonly { units: readonly LuckUnit[]; events: readonly LuckEvent[] }[], lookup: GrowthLookup): Map<string, Luck> {
  const byKey = new Map<string, LuckEntry[]>();
  for (const b of battles) for (const u of b.units) byKey.set(u.key, [...(byKey.get(u.key) ?? []), { unit: u, events: b.events }]);
  const out = new Map<string, Luck>();
  for (const [key, list] of byKey) {
    const luck = growthLuck(list, lookup);
    if (luck) out.set(key, luck);
  }
  return out;
}

/** Within this many points of expected counts as "on expected". */
const EVEN = 0.5;
/** A unit this many points over or under expected shows up as lucky or unlucky in the Roster's filter. */
export const NOTABLE = 1;

export type LuckKind = "lucky" | "unlucky" | "even";
export const luckKind = (difference: number): LuckKind => (difference >= NOTABLE ? "lucky" : difference <= -NOTABLE ? "unlucky" : "even");

/** "+4 over expected", "3 below expected", or "on expected". */
export function luckLabel(difference: number): string {
  const n = Math.round(Math.abs(difference));
  if (Math.abs(difference) < EVEN || n === 0) return "on expected";
  return difference > 0 ? `+${n} over expected` : `${n} below expected`;
}

/** Points to one decimal, without a trailing ".0". */
export const points = (n: number): string => String(Math.round(n * 10) / 10);

/** The Roster's Level-up luck filter. */
export type LuckFilter = "all" | "lucky" | "unlucky";
export const LUCK_FILTERS: readonly LuckFilter[] = ["all", "lucky", "unlucky"];

/**
 * The luck filter the Roster applies: the kept one once the run's luck is read and has someone to show; All while it
 * is read or when there is none, so a kept filter never leaves the Roster empty.
 */
export function shownLuckFilter(kept: LuckFilter, luck: ReadonlyMap<string, unknown> | null): LuckFilter {
  return luck && luck.size > 0 ? kept : "all";
}

/** The luck filter's part of the Roster's Filters badge: 1 while it narrows the list. */
export function luckFilterCount(shown: LuckFilter): number {
  return shown === "all" ? 0 : 1;
}

/**
 * The Roster's Clear Filters: the people filters and the luck filter together. Returns how to put both back, as they
 * were (its Undo).
 */
export function clearWithLuck(clearPeople: () => () => void, kept: LuckFilter, setLuck: (f: LuckFilter) => void): () => void {
  const restorePeople = clearPeople();
  setLuck("all");
  return () => {
    restorePeople();
    setLuck(kept);
  };
}
