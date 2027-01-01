/**
 * Two to four of a run's units side by side (the Roster's Compare units window): their stats and eBST, growths, skill
 * ranks and mastered classes, and what they did in the run, with the best figure in each row marked. The page works
 * out each unit's figures (its stat values, eBST, the reference's growths and the run's battles); this lines them up
 * and picks the best. Nothing here touches the page, so it is tested on its own (scripts/test-unit-comparison.mjs).
 */
import { WEAPON_KEYS, type ValueKey, type WeaponKey } from "./api.ts";
import { hasColumn, type GameFeatures } from "./games.ts";
import type { SkillKey } from "./reference/types.ts";
import { WEAPON_RANKS } from "./reference/weaponRanks.ts";

/** The most units compared at once, and the fewest worth comparing. */
export const MAX_COMPARED = 4;
export const MIN_COMPARED = 2;

const VALUE_ORDER: readonly ValueKey[] = ["hp", "mv", "str", "mag", "dex", "spd", "lck", "def", "res", "cha"];
const VALUE_LABEL: Record<ValueKey, string> = { hp: "HP", mv: "Mv", str: "Str", mag: "Mag", dex: "Dex", spd: "Spd", lck: "Lck", def: "Def", res: "Res", cha: "Cha" };
/** The stats that have growth rates (Mv has none). */
const GROWTH_ORDER = ["hp", "str", "mag", "dex", "spd", "lck", "def", "res", "cha"] as const;
type GrowthKey = (typeof GROWTH_ORDER)[number];
const SKILL_ORDER: readonly SkillKey[] = ["sword", "lance", "axe", "bow", "brawling", "reason", "faith", "authority", "heavy_armor", "riding", "flying"];
const SKILL_NAME: Record<SkillKey, string> = {
  sword: "Sword", lance: "Lance", axe: "Axe", bow: "Bow", brawling: "Brawling", reason: "Reason", faith: "Faith", authority: "Authority",
  heavy_armor: "Heavy Armor", riding: "Riding", flying: "Flying",
};

export const WEAPON_LABEL: Record<WeaponKey, string> = { sword: "Sword", lance: "Lance", axe: "Axe", bow: "Bow", tome: "Tome", staff: "Staff" };

/** The EXP each rank takes to the next one; A is the highest. */
const TO_NEXT: Record<string, readonly [number, string]> = { E: [15, "D"], D: [20, "C"], C: [25, "B"], B: [30, "A"] };

/** "Sword: C, 12 of 25 EXP to B" */
export function weaponRankTitle(weapon: WeaponKey, own: { rank: string; exp: number }): string {
  const next = TO_NEXT[own.rank];
  return `${WEAPON_LABEL[weapon]}: ${own.rank}${next ? `, ${own.exp} of ${next[0]} EXP to ${next[1]}` : ", the highest rank"}`;
}

/** One unit's figures, as the page works them out. */
export interface ComparedUnit {
  key: string;
  /** Stat values (base or on screen, as the Roster shows them). */
  values: Partial<Record<ValueKey, number>>;
  ebst: number;
  /** The character's own growth rates, or null when the Archive doesn't know them. */
  personal: Partial<Record<GrowthKey, number>> | null;
  /** The current class's growth rates and its name, or null when unknown (or a story class kept hidden). */
  cls: { name: string; growths: Partial<Record<GrowthKey, number>> } | null;
  skills: Partial<Record<SkillKey, { rank: string; exp: number }>>;
  /** Level, EXP and weapon ranks, for a game whose roster has them (Awakening). */
  level?: number | null;
  exp?: number | null;
  weapons?: Partial<Record<WeaponKey, { rank: string; exp: number }>>;
  /** Mastered classes, or null when not read from the game yet. */
  mastered: string[] | null;
  /** What they did over the run's finished battles, or null before those are read. */
  run: { score: number; battles: number; defeats: number | null; damage_dealt: number | null; damage_taken: number | null } | null;
}

/** Which way a row's figures are better: a row with "none" marks nothing (more damage taken isn't better or worse). */
export type Better = "higher" | "none";

export interface CompareCell {
  /** The figure the marks compare, or null when unknown. */
  value: number | null;
  /** How the cell reads ("B+", "45"), or null to show the value. */
  text?: string | null;
  /** More about it, on hover ("30 + 10 (Swordmaster)"). */
  title?: string;
}

export interface CompareRow {
  id: string;
  label: string;
  title?: string;
  cells: CompareCell[];
  /** Whether each cell holds the row's best figure. */
  best: boolean[];
}

export interface CompareSection {
  id: string;
  title: string;
  rows: CompareRow[];
}

/**
 * Which values are the best: every one equal to the highest, when at least two are known and they aren't all the
 * same. Nothing is marked for a row that has no better direction.
 */
export function bestMarks(values: readonly (number | null)[], better: Better = "higher"): boolean[] {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (better === "none" || known.length < 2) return values.map(() => false);
  const top = Math.max(...known);
  if (known.every((v) => v === top)) return values.map(() => false);
  return values.map((v) => v === top);
}

const row = (id: string, label: string, cells: CompareCell[], better: Better = "higher", title?: string): CompareRow => ({
  id, label, cells, best: bestMarks(cells.map((c) => c.value), better), ...(title ? { title } : {}),
});

const rankIndex = (rank: string | undefined) => (rank ? WEAPON_RANKS.indexOf(rank as (typeof WEAPON_RANKS)[number]) : -1);
/** A skill's standing as one number: its rank first, then the experience within that rank. */
const skillStanding = (s: { rank: string; exp: number } | undefined): number | null => {
  const index = rankIndex(s?.rank);
  return s && index >= 0 ? index * 10000 + Math.max(0, s.exp) : null;
};

const rankCell = (own: { rank: string; exp: number } | undefined): CompareCell => {
  const value = skillStanding(own);
  return value === null ? { value: null } : { value, text: own!.rank, title: `${own!.rank}, ${own!.exp} EXP within this rank` };
};

const sum = (values: (number | undefined)[]) => values.reduce<number>((a, v) => a + (v ?? 0), 0);

/** The sections the window shows, in order; skill rows only for skills one of the units has some rank or EXP in. */
export function compareUnits(units: readonly ComparedUnit[], fmtEbst: (n: number) => string = (n) => String(Math.round(n * 10) / 10), game?: GameFeatures): CompareSection[] {
  const stats: CompareRow[] = [
    ...VALUE_ORDER.map((k) => row(k, VALUE_LABEL[k], units.map((u) => ({ value: u.values[k] ?? null })))),
    row("ebst", "eBST", units.map((u) => ({ value: u.ebst, text: fmtEbst(u.ebst) }))),
  ];

  // A growth is the character's own plus the current class's, as at a level-up; personal alone when the class is unknown.
  const growth = (u: ComparedUnit, k: GrowthKey): CompareCell => {
    if (!u.personal || u.personal[k] === undefined) return { value: null };
    const own = u.personal[k]!;
    const extra = u.cls?.growths[k];
    if (extra === undefined) return { value: own, text: `${own}%`, title: `${own}% personal` };
    return { value: own + extra, text: `${own + extra}%`, title: `${own}% personal ${extra < 0 ? "−" : "+"} ${Math.abs(extra)}% ${u.cls!.name}` };
  };
  const growths: CompareRow[] = [
    ...GROWTH_ORDER.map((k) => row(`growth-${k}`, VALUE_LABEL[k], units.map((u) => growth(u, k)))),
    row(
      "growth-personal",
      "Personal total",
      units.map((u) => (u.personal ? { value: sum(GROWTH_ORDER.map((k) => u.personal![k])), text: `${sum(GROWTH_ORDER.map((k) => u.personal![k]))}%` } : { value: null })),
      "higher",
      "The character's own growth rates added up, without the class",
    ),
  ];

  const skillRows = SKILL_ORDER.filter((s) => units.some((u) => {
    const own = u.skills[s];
    return !!own && (rankIndex(own.rank) > 0 || own.exp > 0);
  })).map((s) => row(`skill-${s}`, SKILL_NAME[s], units.map((u) => rankCell(u.skills[s]))));
  const skills: CompareRow[] = [
    ...skillRows,
    row("mastered", "Classes mastered", units.map((u) => (u.mastered
      ? { value: u.mastered.length, title: u.mastered.length ? u.mastered.join(", ") : "None yet" }
      : { value: null }))),
  ];

  const runRow = (id: string, label: string, pick: (r: NonNullable<ComparedUnit["run"]>) => number | null, better: Better = "higher", title?: string) =>
    row(id, label, units.map((u) => ({ value: u.run ? pick(u.run) : null })), better, title);
  const run: CompareRow[] = [
    runRow("score", "Score", (r) => r.score, "higher", "Damage dealt plus half the healing done, averaged over the battles they were deployed in"),
    runRow("battles", "Battles", (r) => r.battles, "none"),
    runRow("defeats", "Defeats", (r) => r.defeats),
    runRow("damage-dealt", "Damage dealt", (r) => r.damage_dealt),
    runRow("damage-taken", "Damage taken", (r) => r.damage_taken, "none", "Not marked: a unit that holds the line takes more"),
  ];

  // A game that lacks these keeps only its own stats: growths, ranks and mastery are Three Houses' reference.
  if (game && !game.reference) {
    const own = stats.filter((r) => hasColumn(game, r.id)).map((r) => ({ ...r, label: game.statLabels[r.id as ValueKey] ?? r.label }));
    if (!game.levels) return [{ id: "stats", title: "Stats", rows: own }];
    const level = row("level", "Level", units.map((u) => (u.level ? { value: u.level, title: `${u.exp ?? 0} EXP` } : { value: null })));
    const weapons = WEAPON_KEYS.filter((w) => units.some((u) => u.weapons?.[w])).map((w) => row(`weapon-${w}`, WEAPON_LABEL[w], units.map((u) => rankCell(u.weapons?.[w]))));
    return [
      { id: "stats", title: "Stats", rows: [level, ...own] },
      ...(weapons.length ? [{ id: "weapons", title: "Weapon ranks", rows: weapons }] : []),
    ];
  }

  return [
    { id: "stats", title: "Stats", rows: stats },
    { id: "growths", title: "Growth rates", rows: growths },
    { id: "skills", title: "Skills", rows: skills },
    { id: "run", title: "In this run", rows: run },
  ];
}

/**
 * The units the window opens with: the one picked on the Roster and the next ones listed, up to two; or what was
 * compared last time, when those are still on the Roster.
 */
export function initialPicks(listed: readonly string[], current: string | null, last: readonly string[] = []): string[] {
  const kept = last.filter((k, i) => listed.includes(k) && last.indexOf(k) === i).slice(0, MAX_COMPARED);
  if (kept.length >= MIN_COMPARED) return kept;
  const first = current && listed.includes(current) ? current : listed[0];
  if (!first) return [];
  const next = listed.find((k) => k !== first);
  return next ? [first, next] : [first];
}

/** Where a run's last picks are kept between visits, one key per run so another run's never open. */
export const comparePicksKey = (runId: string) => `divine-pulse-compare-units:${runId}`;

/** The unit keys kept under comparePicksKey: strings only, no repeats, at most MAX_COMPARED; none when unreadable. */
export function readKeptPicks(raw: string | null): string[] {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  const keys = saved.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 200);
  return keys.filter((k, i) => keys.indexOf(k) === i).slice(0, MAX_COMPARED);
}

/** The picks when opened from a unit's card: that unit, then the next one listed (the first when it is last). */
export function picksFrom(listed: readonly string[], key: string): string[] {
  const at = listed.indexOf(key);
  if (at < 0) return initialPicks(listed, null);
  const next = listed.slice(at + 1).concat(listed.slice(0, at)).find((k) => k !== key);
  return next ? [key, next] : [key];
}

/** The picks with `key` added (at most MAX_COMPARED, no repeats) or taken out. */
export function togglePick(picks: readonly string[], key: string): string[] {
  if (picks.includes(key)) return picks.filter((k) => k !== key);
  return picks.length >= MAX_COMPARED ? [...picks] : [...picks, key];
}
