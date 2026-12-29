/**
 * The support pairs the run's unit plans aim for (UnitPlan.supports), by pair, for the Supports page. A pair planned
 * from both sides keeps the higher rank. Only plans are known: support levels aren't read from the game. Pure, so it
 * is tested on its own (scripts/test-plan-progress.mjs).
 */
import type { PlanSupportRank, Unit } from "./api";
import { livingUnits } from "./roster.ts";

const RANK_ORDER: readonly PlanSupportRank[] = ["C", "B", "A", "A+", "S"];

export interface PlannedPair {
  rank: PlanSupportRank;
  /** The names of the units whose plans have it, in roster order. */
  by: string[];
}

/** One key per pair of Characters page keys, whichever comes first. */
export const pairId = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Every planned pair of living units still in the army, with no partner who fell; `charKey` gives a unit's Characters page key (portraits.ts `characterKeyOfUnit`). */
export function plannedPairs(units: readonly Unit[], charKey: (u: Unit) => string | null): Map<string, PlannedPair> {
  const out = new Map<string, PlannedPair>();
  const fallen = new Set(units.filter((u) => u.death).map(charKey));
  for (const unit of livingUnits(units)) {
    const me = charKey(unit);
    if (!me) continue;
    for (const s of unit.plan?.supports ?? []) {
      if (!s.partner || s.partner === me || fallen.has(s.partner)) continue;
      const id = pairId(me, s.partner);
      const had = out.get(id);
      const rank = had && RANK_ORDER.indexOf(had.rank) >= RANK_ORDER.indexOf(s.rank) ? had.rank : s.rank;
      out.set(id, { rank, by: [...(had?.by ?? []), unit.name] });
    }
  }
  return out;
}

/** "Planned: A, in Hilda's plan" (or "in Hilda's and Claude's plans"). */
export function plannedTitle(p: PlannedPair): string {
  const by = p.by.length === 1 ? `${p.by[0]}'s plan` : `${p.by.slice(0, -1).join(", ")}'s and ${p.by.at(-1)}'s plans`;
  return `Planned: ${p.rank}, in ${by}`;
}
