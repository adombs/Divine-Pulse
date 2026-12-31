/**
 * What the run's plans add up to at its end (#650), for the Team plan's Endings: the pairs planned to a paired ending
 * (S with Byleth, A between two others), who is planned into more than one, the pairs planned one rank short of theirs,
 * and who has none planned with whom they still could. Which ending a unit planned into two gets isn't said:
 * the game goes by support points, which plans don't know. Pure; tested by scripts/test-plan-endings.mjs.
 */
import type { PlanSupport, PlanSupportRank, Unit, UnitPlan } from "./api";
import { pairId, plannedPairs } from "./plannedSupports.ts";
import { endingRank, pairRoutes, pairsByPartner, type RouteId, type SupportPair } from "./reference/supportRules.ts";
import { livingUnits, onRoster } from "./roster.ts";

export type EndingRank = "A" | "S";

/** One side of a pair: its Characters page key and its unit, null for someone not in the army yet. */
export interface EndingSide {
  key: string;
  name: string;
  unit: Unit | null;
}

export interface EndingPair {
  id: string;
  a: EndingSide;
  b: EndingSide;
  /** The rank its paired ending takes. */
  rank: EndingRank;
  /** Those of the two planned into another ending as well. */
  twice: EndingSide[];
  /** Whether the run's route rules the pair out. */
  offRoute: boolean;
}

/** A pair planned one rank short of its ending. */
export interface ShortPair extends EndingPair {
  now: PlanSupportRank;
}

export interface EndingPartner {
  unit: Unit;
  rank: EndingRank;
  /** Already planned into an ending with someone else. */
  taken: boolean;
}

export interface Endings {
  planned: EndingPair[];
  /** Planned one rank short: B between two others, A with Byleth. */
  could: ShortPair[];
  /** Living units with no ending planned, each with the living units they could have one with, the free ones first. */
  none: { unit: Unit; partners: EndingPartner[] }[];
}

export interface EndingLookups {
  charKey: (u: Unit) => string | null;
  nameOf: (key: string) => string;
  pairs: SupportPair[];
  byleth: "M" | "F";
  /** The routes the run can still be on. */
  routes: readonly string[];
}

/** `units` in roster order, with those who left or fell. */
export function planEndings(units: readonly Unit[], { charKey, nameOf, pairs, byleth, routes }: EndingLookups): Endings {
  const living = livingUnits(units).filter((u) => charKey(u));
  const byKey = new Map(living.map((u) => [charKey(u)!, u]));
  // A partner who fell or left can't be there at the end; one who hasn't joined yet still can.
  const gone = new Set(units.filter((u) => !onRoster(u) || u.death).map(charKey).filter((k) => k && !byKey.has(k)));
  const side = (key: string): EndingSide => ({ key, name: byKey.get(key)?.name ?? nameOf(key), unit: byKey.get(key) ?? null });
  const possible = (p: SupportPair) => { const own = pairRoutes(p) as RouteId[] | null; return !own || own.some((r) => routes.includes(r)); };

  const partnersOf = new Map(living.map((u) => [charKey(u)!, pairsByPartner(pairs, charKey(u)!, byleth)]));
  const plans = plannedPairs(units, charKey);
  const planned: EndingPair[] = [];
  const could: ShortPair[] = [];
  const endings = new Map<string, number>();
  const seen = new Set<string>();
  for (const unit of living) {
    const me = charKey(unit)!;
    for (const [partner, pair] of partnersOf.get(me)!) {
      const id = pairId(me, partner);
      const plan = plans.get(id);
      const rank = endingRank(pair);
      if (!plan || seen.has(id) || !rank || gone.has(partner)) continue;
      seen.add(id);
      const entry: EndingPair = { id, a: side(me), b: side(partner), rank, twice: [], offRoute: !possible(pair) };
      if (plan.rank === rank || (rank === "A" && plan.rank === "A+")) {
        planned.push(entry);
        for (const k of [me, partner]) endings.set(k, (endings.get(k) ?? 0) + 1);
      } else if (plan.rank === (rank === "S" ? "A" : "B") && possible(pair)) could.push({ ...entry, now: plan.rank });
    }
  }
  for (const p of planned) p.twice = [p.a, p.b].filter((s) => endings.get(s.key)! > 1);

  const none = living.filter((u) => !endings.has(charKey(u)!)).map((unit) => {
    const me = charKey(unit)!;
    const partners = [...partnersOf.get(me)!]
      .flatMap(([key, pair]) => {
        const rank = endingRank(pair);
        return byKey.has(key) && rank && possible(pair) ? [{ unit: byKey.get(key)!, rank, taken: endings.has(key) }] : [];
      })
      .sort((a, b) => Number(a.taken) - Number(b.taken) || living.indexOf(a.unit) - living.indexOf(b.unit));
    return { unit, partners };
  });
  return { planned, could, none };
}

/** The plan with a support partner at a rank: its rank changed where it stands, or added at the end. */
export function withSupport(plan: UnitPlan, partner: string, rank: PlanSupport["rank"]): UnitPlan {
  const supports = plan.supports ?? [];
  return {
    ...plan,
    supports: supports.some((s) => s.partner === partner) ? supports.map((s) => (s.partner === partner ? { ...s, rank } : s)) : [...supports, { partner, rank }],
  };
}
