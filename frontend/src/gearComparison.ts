/**
 * Two to four weapons or battalions side by side (the Archive's Compare windows, CompareGear.tsx): their figures with
 * the best in each row marked, and who in the run has the rank for a weapon. Nothing here touches the page, so it is
 * tested on its own (scripts/test-class-comparison.mjs).
 */
import type { Unit } from "./api.ts";
import type { Battalion, BattalionStatKey, ReferenceItem, SkillKey } from "./reference/types.ts";
import { WEAPON_RANKS } from "./reference/weaponRanks.ts";
import { livingUnits } from "./roster.ts";
import { bestMarks, type CompareRow, type CompareSection } from "./unitComparison.ts";

export type GearKind = "weapons" | "battalions";

/** Where a run's picks are kept; one place for the Archive without a run. */
export const gearPicksKey = (kind: GearKind, runId: string | null) => `divine-pulse-compare-${kind}:${runId ?? "no-run"}`;

/** What a battalion is picked by: its ID, as a few battalions share a name; the name in imports without IDs. */
export const battalionPick = (b: Pick<Battalion, "id" | "name">) => String(b.id ?? b.name);

const known = (v: number | undefined | null) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0");

function figures<T>(id: string, label: string, list: readonly T[], of: (entry: T) => number | undefined, how: { lower?: boolean; signed?: boolean; title?: string } = {}): CompareRow {
  const values = list.map((entry) => known(of(entry)));
  return {
    id, label, ...(how.title ? { title: how.title } : {}),
    cells: values.map((value) => ({ value, ...(how.signed && value !== null ? { text: signed(value) } : {}) })),
    best: bestMarks(how.lower ? values.map((v) => (v === null ? null : -v)) : values),
  };
}

/** The weapons' figures in the order given. A lighter weapon is better; range and rank are words, not marks. */
export function compareWeapons(weapons: readonly ReferenceItem[]): CompareSection[] {
  return [{
    id: "figures",
    title: "Figures",
    rows: [
      figures("might", "Might", weapons, (w) => w.might),
      figures("hit", "Hit", weapons, (w) => w.hit),
      figures("crit", "Crit", weapons, (w) => w.crit),
      figures("weight", "Weight", weapons, (w) => w.weight, { lower: true, title: "Lighter is better: weight slows the unit down" }),
      figures("uses", "Uses", weapons, (w) => w.uses),
    ],
  }];
}

const STATS: readonly [BattalionStatKey, string][] = [
  ["phys_atk", "Phys Atk"], ["mag_atk", "Mag Atk"], ["hit", "Hit"], ["crit", "Crit"], ["avo", "Avo"], ["prt", "Prt"], ["rsl", "Rsl"], ["cha", "Cha"],
];

/** The battalions' figures in the order given: endurance and modifiers at levels 1 and 5, then the gambit's. */
export function compareBattalions(battalions: readonly Battalion[]): CompareSection[] {
  const modifiers = (level: 1 | 5): CompareRow[] => STATS.map(([k, label]) =>
    figures(`lv${level}-${k}`, label, battalions, (b) => b.stats_by_level?.[level - 1]?.[k] ?? (level === 1 ? b.stats?.[k] : undefined), { signed: true }));
  // Imports read before the levels were kept have level 1 only.
  const levels = battalions.some((b) => b.stats_by_level?.length === 5);
  return [
    { id: "lv1", title: "At level 1", rows: [figures("endurance", "Endurance", battalions, (b) => b.endurance), ...modifiers(1)] },
    ...(levels ? [{ id: "lv5", title: "At level 5", rows: modifiers(5) }] : []),
    {
      id: "gambit",
      title: "Gambit",
      rows: [
        figures("gambit-might", "Might", battalions, (b) => b.gambit?.might),
        figures("gambit-hit", "Hit", battalions, (b) => b.gambit?.hit),
        figures("gambit-uses", "Uses", battalions, (b) => b.gambit?.uses, { title: "Uses per battle" }),
        figures("gambit-tiles", "Tiles", battalions, (b) => b.gambit?.area?.cells.length, { title: "How many tiles it covers" }),
      ],
    },
  ];
}

const SKILL_OF: Record<string, SkillKey> = { Sword: "sword", Lance: "lance", Axe: "axe", Bow: "bow", Gauntlet: "brawling", Gauntlets: "brawling", Brawling: "brawling" };
const rankAt = (rank: string | undefined) => WEAPON_RANKS.findIndex((r) => r === rank);

/**
 * The run's living units whose rank reaches the weapon's, by name; null when its type or rank isn't known. Whether
 * their class can use the weapon is another matter, so the window says "has the rank", not "can use it".
 */
export function haveRankFor(units: readonly Unit[], weapon: Pick<ReferenceItem, "weapon_type" | "rank">): Unit[] | null {
  const skill = SKILL_OF[weapon.weapon_type ?? ""];
  const needed = rankAt(weapon.rank);
  if (!skill || needed < 0) return null;
  return livingUnits(units).filter((u) => rankAt(u.skills?.[skill]?.rank) >= needed).sort((a, b) => a.name.localeCompare(b.name));
}
