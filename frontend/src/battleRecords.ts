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
