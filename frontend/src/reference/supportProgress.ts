/**
 * How far each pair's support has got in the run, from the points the game holds (GET /api/runs/{id}/supports). The
 * game keeps no rank: it follows from the points. They stop on a rank's threshold until its conversation has been
 * seen, and are above it afterwards. Plus ranks (C+, B+, A+) and S don't show in the points, so a pair past one reads
 * as the plain rank under it. Pure, so it is tested on its own (scripts/test-support-progress.mjs).
 */
import type { SupportPoints } from "../api";
import type { SupportPair } from "./supportRules";

export type PointRank = "C" | "B" | "A";
const THRESHOLDS: readonly (readonly [PointRank, number])[] = [["C", 100], ["B", 300], ["A", 600]];

export interface PairProgress {
  points: number;
  /** The highest of C, B and A whose conversation has been seen. */
  rank: PointRank | null;
  /** The rank whose conversation is waiting: the points stand exactly on its threshold. */
  ready: PointRank | null;
  /** The next rank to gain points for and the points it needs; null once the pair has no more (or one is waiting). */
  next: { rank: PointRank; at: number } | null;
}

export type RunSupports = ReadonlyMap<string, number>;

const idKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The run's points by pair of character IDs; null when they were never read. */
export function supportPoints(read: readonly SupportPoints[] | null): RunSupports | null {
  return read && new Map(read.map((s) => [idKey(s.a, s.b), s.points]));
}

/** One pair's progress; null when the run's points were never read or the pair isn't one the import numbers. */
export function pairProgress(pair: SupportPair, run: RunSupports | null): PairProgress | null {
  if (!run || !pair.ids) return null;
  const points = run.get(idKey(...pair.ids)) ?? 0;
  const own = THRESHOLDS.filter(([rank]) => pair.ranks.includes(rank));
  const next = own.find(([, at]) => points <= at);
  const ready = next && points === next[1] ? next[0] : null;
  return {
    points,
    rank: own.filter(([, at]) => points > at).at(-1)?.[0] ?? null,
    ready,
    next: next && !ready ? { rank: next[0], at: next[1] } : null,
  };
}

/** In a sentence: "B conversation waiting", "C, 212 of 300 points to B", "A, 601 points". */
export function progressText(p: PairProgress): string {
  if (p.ready) return `${p.ready} conversation waiting${p.rank ? ` (now ${p.rank})` : ""}`;
  const now = p.rank ?? "No rank yet";
  return p.next ? `${now}, ${p.points} of ${p.next.at} points to ${p.next.rank}` : `${now}, ${p.points} points`;
}
