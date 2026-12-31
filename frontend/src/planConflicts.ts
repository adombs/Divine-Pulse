/**
 * Where the run's unit plans don't agree with each other, for the Team plan's Plans to settle and the Planner: a
 * battalion or a weapon planned for more than one unit, a support only one side plans (or at another rank), more than
 * one S support around one unit, and a support with someone who fell or left the army. Nothing says how many of a
 * weapon or battalion the game gives, so the words say what is planned, never that it can't be. Pure; tested by
 * scripts/test-plan-conflicts.mjs.
 */
import type { PlanSupport, Unit } from "./api";
import { onRoster } from "./roster.ts";

export type PlanConflictKind = "battalion" | "weapon" | "support";

export interface PlanConflict {
  /** The same while the plans stay as they are, so a dismissed one comes back once they change. */
  id: string;
  kind: PlanConflictKind;
  /** The units whose plans can settle it, in roster order. */
  units: Unit[];
  text: string;
}

export interface PlanLookups {
  /** A unit's Characters page key (portraits.ts `characterKeyOfUnit`). */
  charKey: (u: Unit) => string | null;
  /** A character's name by that key, for someone not in the run. */
  nameOf: (key: string) => string;
  /** Whether an entry of the planned equipment is a weapon; items are bought by the handful. */
  isWeapon: (name: string) => boolean;
}

const listed = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The units planning each name, one entry per unit, in roster order. */
function plannedBy(units: readonly Unit[], names: (u: Unit) => readonly string[]): Map<string, Unit[]> {
  const out = new Map<string, Unit[]>();
  for (const u of units) for (const name of new Set(names(u))) if (name) out.set(name, [...(out.get(name) ?? []), u]);
  return out;
}

const keysOf = (units: readonly Unit[]) => units.map((u) => u.key).sort().join("+");

export function planConflicts(all: readonly Unit[], { charKey, nameOf, isWeapon }: PlanLookups): PlanConflict[] {
  const here = all.filter((u) => onRoster(u) && !u.death);
  const planned = here.filter((u) => u.plan);
  const out: PlanConflict[] = [];

  for (const [name, units] of plannedBy(planned, (u) => [u.plan!.battalion])) {
    if (units.length > 1) out.push({ id: `battalion:${name}:${keysOf(units)}`, kind: "battalion", units, text: `${name} is planned for ${listed(units.map((u) => u.name))}` });
  }

  for (const [name, units] of plannedBy(planned, (u) => u.plan!.equipment.filter(isWeapon))) {
    const carried = here.reduce((n, u) => n + (u.inventory ?? []).filter((i) => i.name === name).length, 0);
    if (units.length <= Math.max(1, carried)) continue;
    out.push({ id: `weapon:${name}:${keysOf(units)}:${carried}`, kind: "weapon", units, text: `${name} is planned for ${listed(units.map((u) => u.name))}, and the army carries ${carried || "none"}` });
  }

  const byCharacter = new Map<string, Unit>();
  // Someone on the Roster comes before a stored unit of the same character who left.
  for (const u of [...here, ...all]) { const k = charKey(u); if (k && !byCharacter.has(k)) byCharacter.set(k, u); }
  const supports = (u: Unit): readonly PlanSupport[] => (u.plan?.supports ?? []).filter((s) => s.partner && s.partner !== charKey(u));
  const gone = (u: Unit | undefined) => !!u && !here.includes(u);

  // Everyone's S partners, whichever side plans it: character key -> partner keys, in the order planned.
  const bonds = new Map<string, Set<string>>();
  const bond = (a: string, b: string) => bonds.set(a, (bonds.get(a) ?? new Set<string>()).add(b));

  for (const u of planned) {
    const me = charKey(u);
    if (!me) continue;
    for (const s of supports(u)) {
      const partner = byCharacter.get(s.partner);
      if (gone(partner)) {
        out.push({ id: `gone:${u.key}:${s.partner}:${s.rank}`, kind: "support", units: [u], text: `${u.name} plans ${s.rank} with ${partner!.name}, who ${partner!.death ? "fell" : "left the army"}` });
        continue;
      }
      if (s.rank === "S") { bond(me, s.partner); bond(s.partner, me); }
      // Someone not in the run yet, or without any supports planned, has nothing that disagrees.
      if (!partner || !supports(partner).length) continue;
      const back = supports(partner).find((x) => x.partner === me);
      const pair = [u, partner].sort((a, b) => here.indexOf(a) - here.indexOf(b));
      if (!back) out.push({ id: `one-side:${u.key}:${partner.key}:${s.rank}`, kind: "support", units: pair, text: `${u.name} plans ${s.rank} with ${partner.name}, whose plan leaves ${u.name} out` });
      // Told once, always from the same one: the Team plan and the Planner list the units in different orders.
      else if (back.rank !== s.rank && u.key < partner.key) out.push({ id: `ranks:${u.key}:${s.rank}:${partner.key}:${back.rank}`, kind: "support", units: pair, text: `${u.name} plans ${s.rank} with ${partner.name}, who plans ${back.rank}` });
    }
  }

  for (const [key, partners] of bonds) {
    if (partners.size < 2) continue;
    const name = byCharacter.get(key)?.name ?? nameOf(key);
    const units = here.filter((u) => { const k = charKey(u); return supports(u).some((s) => s.rank === "S" && (k === key || s.partner === key)); });
    out.push({ id: `s:${key}:${[...partners].sort().join("+")}`, kind: "support", units, text: `An S support is planned between ${name} and each of ${listed([...partners].map((p) => byCharacter.get(p)?.name ?? nameOf(p)))}` });
  }
  return out;
}

/** The dismissed ids as kept in the window's storage. */
export function readDismissed(raw: string | null): string[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
