/** Two to four runs side by side: the same figures for each, chapter by chapter, from the battles each run recorded. */
import type { Battle } from "../../api";
import { recordedSum } from "./model";
import { isLost } from "./marks";
import { buildRunLedger } from "./runStatsLedger";
import { battleSlot } from "./scenarios";
import { runBattles } from "./stats";

export const MIN_COMPARED = 2;
export const MAX_COMPARED = 4;

/** What each chapter shows for each run. For all of these, less is better. */
export const FIGURES = [
  { key: "turns", label: "Turns" },
  { key: "seconds", label: "Time" },
  { key: "lost", label: "Lost", hint: "Units that fell or left the battle" },
  { key: "pulses", label: "Pulses", hint: "Divine Pulses used" },
] as const;
export type FigureKey = (typeof FIGURES)[number]["key"];
export type Figures = Record<FigureKey, number | null>;

export interface CompareInput { id: string; name: string; battles: Battle[] }
export interface TopUnit { key: string; name: string; score: number }
export interface RunTotals { seconds: number; turns: number | null; losses: number; level_ups: number; flawless: number; battles: number }
export interface ChapterRow {
  key: string;
  title: string;
  /** Per run, in the order the runs were given: null where that run has no battle for this chapter. */
  cells: (Figures | null)[];
  /** Per figure and run: whether it is the best of the runs that have it. */
  best: Record<FigureKey, boolean[]>;
}
export interface Comparison { totals: RunTotals[]; top: TopUnit[][]; chapters: ChapterRow[] }

/** The runs a comparison opens with: the one looked at, and the last played of the others that has battles. */
export function firstPicks(runs: readonly { id: string; updated_at: string; battle_count: number }[], initial: string | null): string[] {
  const byPlayed = [...runs].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const first = runs.find((r) => r.id === initial) ?? byPlayed[0];
  const second = byPlayed.find((r) => r !== first && r.battle_count > 0) ?? byPlayed.find((r) => r !== first);
  return [first, second].flatMap((r) => (r ? [r.id] : []));
}

/** Which of these figures is the best (the lowest): none unless at least two are known and they are not all the same. */
export function bestMarks(values: (number | null)[]): boolean[] {
  const known = values.filter((v): v is number => v !== null);
  const low = Math.min(...known);
  const differ = known.length >= MIN_COMPARED && known.some((v) => v !== low);
  return values.map((v) => differ && v === low);
}

function chapterFigures(battles: Battle[]): Figures {
  return {
    turns: recordedSum(battles.map((b) => b.turn)),
    seconds: battles.reduce((n, b) => n + b.seconds, 0),
    lost: battles.reduce((n, b) => n + b.units.filter(isLost).length, 0),
    pulses: battles.reduce((n, b) => n + b.divine_pulses, 0),
  };
}

/** `battles` of each run are what its statistics count (see rosterRule.ts); a live or unfinished battle is left out. */
export function compareRuns(inputs: CompareInput[], topCount = 3): Comparison {
  const ledgers = inputs.map((input) => buildRunLedger(input.battles, "characters"));
  const totals = ledgers.map(({ run }) => ({ seconds: run.seconds, turns: run.turns, losses: run.losses, level_ups: run.level_ups, flawless: run.flawless, battles: run.battles }));
  const top = ledgers.map(({ rows }) => rows.map((r) => ({ key: r.id, name: r.name, score: r.values.combat[0] ?? 0 }))
    .filter((u) => u.score > 0).sort((a, b) => b.score - a.score).slice(0, topCount));

  // A chapter is listed by the battle it is, so runs on different routes line up where they fought the same battle
  // and list the rest by name.
  const slots = new Map<string, { title: string; order: number; battles: Battle[][] }>();
  ledgers.forEach(({ battles }, index) => {
    for (const battle of runBattles(battles)) {
      const slot = battleSlot(battle);
      const entry = slots.get(slot.key) ?? { title: slot.title, order: slot.order, battles: inputs.map(() => []) };
      slots.set(slot.key, entry);
      entry.battles[index].push(battle);
    }
  });
  const chapters = [...slots].sort(([ak, a], [bk, b]) => a.order - b.order || ak.localeCompare(bk)).map(([key, entry]): ChapterRow => {
    const cells = entry.battles.map((list) => (list.length ? chapterFigures(list) : null));
    const best = Object.fromEntries(FIGURES.map(({ key: figure }) => [figure, bestMarks(cells.map((c) => c?.[figure] ?? null))])) as Record<FigureKey, boolean[]>;
    return { key, title: entry.title, cells, best };
  });
  return { totals, top, chapters };
}
