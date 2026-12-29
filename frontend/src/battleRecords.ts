/**
 * Personal bests across every run: for each battle (its scenario, and quest for a quest battle), the clear with the
 * fewest turns and the fastest one, and how a given clear stands against the others. Built from GET /battles/records,
 * which leaves out set-aside battles and battles whose scenario or turns weren't read. Pure, so it is tested on its own
 * (scripts/test-battle-records.mjs).
 */
import type { BattleSummary } from "./api";

export interface PersonalBest {
  key: string;
  /** The newest clear, for the battle's name. */
  latest: BattleSummary;
  fewestTurns: BattleSummary;
  fastest: BattleSummary;
  clears: number;
  runs: number;
}

/** Which battle a clear is: its scenario, and its quest when it's for one. */
export const recordKey = (b: { scenario?: number | null; quest?: number | null }): string => `${b.scenario ?? "?"}:${b.quest ?? ""}`;

const byTurns = (a: BattleSummary, b: BattleSummary) => a.turn - b.turn || a.seconds - b.seconds || a.started_at.localeCompare(b.started_at);
const bySpeed = (a: BattleSummary, b: BattleSummary) => a.seconds - b.seconds || a.turn - b.turn || a.started_at.localeCompare(b.started_at);

/** Each battle's bests, the battles cleared most often first, then by name of key. */
export function personalBests(records: readonly BattleSummary[]): PersonalBest[] {
  const groups = new Map<string, BattleSummary[]>();
  for (const r of records) groups.set(recordKey(r), [...(groups.get(recordKey(r)) ?? []), r]);
  return [...groups.entries()].map(([key, list]) => ({
    key,
    latest: [...list].sort((a, b) => b.started_at.localeCompare(a.started_at))[0],
    fewestTurns: [...list].sort(byTurns)[0],
    fastest: [...list].sort(bySpeed)[0],
    clears: list.length,
    runs: new Set(list.map((r) => r.run_id)).size,
  })).sort((a, b) => a.latest.scenario - b.latest.scenario || a.key.localeCompare(b.key));
}

/** Whether any battle was cleared more than once, in any run: only then is there a best to show. */
export const hasRepeats = (records: readonly BattleSummary[]): boolean => new Set(records.map(recordKey)).size < records.length;

export interface ClearStanding {
  /** The best of the other clears, or null when this is the first. */
  bestTurns: BattleSummary | null;
  bestTime: BattleSummary | null;
  /** This clear beats every other one (or is the first): fewest turns, fastest. */
  recordTurns: boolean;
  recordTime: boolean;
}

/**
 * How a battle stands against the player's other clears of the same battle, in any run. `battle` is the one on screen
 * (its turn and seconds as they are now, for a battle in progress too).
 */
export function clearStanding(records: readonly BattleSummary[], battle: { id: string; scenario?: number | null; quest?: number | null; turn: number | null; seconds: number }): ClearStanding | null {
  if (battle.scenario === null || battle.scenario === undefined) return null;
  const others = records.filter((r) => r.battle_id !== battle.id && recordKey(r) === recordKey(battle));
  const bestTurns = [...others].sort(byTurns)[0] ?? null;
  const bestTime = [...others].sort(bySpeed)[0] ?? null;
  return {
    bestTurns,
    bestTime,
    recordTurns: battle.turn !== null && (!bestTurns || battle.turn < bestTurns.turn),
    recordTime: !bestTime || battle.seconds < bestTime.seconds,
  };
}

export interface RunBest extends PersonalBest {
  /** The run's own best clear of the battle: fewest turns, then fastest. */
  mine: BattleSummary;
  /** The run holds the fewest-turns record over every run. */
  record: boolean;
}

/**
 * Personal bests for the battles one run has cleared, in the order the run first cleared them, each with the run's own
 * best beside every run's. Only battles cleared more than once (in this run or any other) are listed, as in
 * personalBests' list on History.
 */
export function runBests(records: readonly BattleSummary[], runId: string): RunBest[] {
  const all = new Map(personalBests(records).map((b) => [b.key, b]));
  const mine = new Map<string, BattleSummary[]>();
  for (const r of records) if (r.run_id === runId) mine.set(recordKey(r), [...(mine.get(recordKey(r)) ?? []), r]);
  const first = (list: BattleSummary[]) => list.reduce((a, b) => (b.started_at < a.started_at ? b : a)).started_at;
  return [...mine.entries()]
    .map(([key, list]) => ({ best: all.get(key)!, list, first: first(list) }))
    .filter(({ best }) => best.clears > 1)
    .sort((a, b) => a.first.localeCompare(b.first) || a.best.key.localeCompare(b.best.key))
    .map(({ best, list }) => ({ ...best, mine: [...list].sort(byTurns)[0], record: best.fewestTurns.run_id === runId }));
}
