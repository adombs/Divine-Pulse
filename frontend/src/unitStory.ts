/**
 * A unit's story over the run (#594): each battle they fought, oldest first, with class changes, levels gained, what
 * they defeated and took, MVPs and falls, plus totals and their level and stats battle by battle for the charts. Pure:
 * the Story window turns the run's statistics (battle/stats.ts `characterStats`) into StoryBattles. Tested by
 * scripts/test-unit-story.mjs.
 */
import type { ValueKey } from "./api";

export interface StoryBattle {
  id: string;
  title: string;
  startedAt: string;
  live: boolean;
  className: string;
  startLevel: number;
  level: number;
  levelUps: number;
  gains: Partial<Record<ValueKey, number>>;
  defeats: number | null;
  dealt: number | null;
  taken: number | null;
  mvp: boolean;
  /** Ended off the map: fell or retreated. */
  lost: boolean;
  /** As someone's adjutant, not on the map. */
  adjutant: boolean;
  /** On-screen values at the end of the battle (or now, while it is fought). */
  now: Partial<Record<ValueKey, number>>;
}

export interface StoryRow extends StoryBattle {
  /** The class they were in before, when this battle shows a new one. */
  classBefore: string | null;
  /** "Str +1, Spd +2" ("" for none). */
  gainsText: string;
}

/** A value as their first battle began, then at the end of each battle. */
export interface StorySeries { key: ValueKey | "level"; label: string; values: number[] }

export interface UnitStory {
  rows: StoryRow[];
  totals: { battles: number; defeats: number | null; dealt: number | null; taken: number | null; mvps: number; levelUps: number; lost: number; classes: string[] };
  series: StorySeries[];
}

/** The stats the charts follow, in the Roster's order (Lck, Cha and Mv change least). */
export const STORY_STATS: [ValueKey, string][] = [["hp", "HP"], ["str", "Str"], ["mag", "Mag"], ["dex", "Dex"], ["spd", "Spd"], ["def", "Def"], ["res", "Res"]];
const GAIN_ORDER: ValueKey[] = ["hp", "str", "mag", "dex", "spd", "lck", "def", "res", "cha", "mv"];
const GAIN_LABEL: Record<ValueKey, string> = { hp: "HP", str: "Str", mag: "Mag", dex: "Dex", spd: "Spd", lck: "Lck", def: "Def", res: "Res", cha: "Cha", mv: "Mv" };

const add = (total: number | null, value: number | null) => (value === null ? total : (total ?? 0) + value);

export function gainsText(gains: Partial<Record<ValueKey, number>>): string {
  return GAIN_ORDER.filter((k) => (gains[k] ?? 0) > 0).map((k) => `${GAIN_LABEL[k]} +${gains[k]}`).join(", ");
}

/** The story from the unit's battles, in any order. */
export function unitStory(battles: readonly StoryBattle[]): UnitStory {
  const ordered = [...battles].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const classes: string[] = [];
  let previous: string | null = null;
  const rows = ordered.map((b): StoryRow => {
    const classBefore = previous !== null && b.className && b.className !== previous ? previous : null;
    if (b.className) {
      if (!classes.includes(b.className)) classes.push(b.className);
      previous = b.className;
    }
    return { ...b, classBefore, gainsText: gainsText(b.gains) };
  });
  const totals = rows.reduce((t, r) => ({
    ...t,
    defeats: add(t.defeats, r.defeats), dealt: add(t.dealt, r.dealt), taken: add(t.taken, r.taken),
    mvps: t.mvps + Number(r.mvp), levelUps: t.levelUps + r.levelUps, lost: t.lost + Number(r.lost),
  }), { battles: rows.length, defeats: null as number | null, dealt: null as number | null, taken: null as number | null, mvps: 0, levelUps: 0, lost: 0, classes });
  const first = rows[0];
  const series: StorySeries[] = !first ? [] : [
    { key: "level" as const, label: "Level", values: [first.startLevel, ...rows.map((r) => r.level)] },
    ...STORY_STATS.map(([key, label]): StorySeries => ({
      key, label,
      values: [(first.now[key] ?? NaN) - (first.gains[key] ?? 0), ...rows.map((r) => r.now[key] ?? NaN)],
    })),
  ].filter((s) => s.values.every(Number.isFinite));
  return { rows, totals, series };
}

/** A chart's line as SVG points in a width × height box, lowest value at the bottom (a flat line sits in the middle). */
export function sparkPoints(values: readonly number[], width: number, height: number): string {
  if (!values.length) return "";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const x = (i: number) => (values.length === 1 ? width / 2 : (i / (values.length - 1)) * width);
  const y = (v: number) => (hi === lo ? height / 2 : height - ((v - lo) / (hi - lo)) * height);
  return values.map((v, i) => `${round(x(i))},${round(y(v))}`).join(" ");
}
const round = (n: number) => Math.round(n * 10) / 10;
