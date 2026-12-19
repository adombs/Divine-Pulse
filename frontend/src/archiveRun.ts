/**
 * What the run has of the Archive's general entries: who carries each weapon or item, and who leads each battalion.
 * Only living units, as the game was last read (the convoy isn't read). Pure, so it is tested on its own
 * (scripts/test-archive-run.mjs); the Archive's Weapons, Items and Battalions tabs show it.
 */
import type { Unit } from "./api";

export interface RunCarrier {
  unit: Unit;
  uses: number;
  /** Full uses; null when the item has none to count. */
  full: number | null;
}

const alive = (u: Unit) => !u.death;

/** Each weapon, item or piece of equipment the run's living units carry, by name, with its carriers by name. */
export function carriersByName(units: readonly Unit[]): Map<string, RunCarrier[]> {
  const out = new Map<string, RunCarrier[]>();
  for (const unit of units.filter(alive)) {
    for (const i of unit.inventory ?? []) {
      if (i.kind === "spell" || i.kind === "other") continue;
      out.set(i.name, [...(out.get(i.name) ?? []), { unit, uses: i.uses, full: i.full }]);
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.unit.name.localeCompare(b.unit.name));
  return out;
}

/** Each battalion a living unit of the run leads, by name, with its leaders by name. */
export function leadersByBattalion(units: readonly Unit[]): Map<string, Unit[]> {
  const out = new Map<string, Unit[]>();
  for (const unit of units.filter(alive)) {
    if (unit.battalion) out.set(unit.battalion, [...(out.get(unit.battalion) ?? []), unit]);
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** A carrier's uses as the Archive words them: "32 of 50 uses", "3 uses", or "" when there is nothing to count. */
export function carrierUses(c: RunCarrier): string {
  if (c.full !== null && c.full > 0) return `${c.uses} of ${c.full} uses`;
  return c.full === null && c.uses > 0 ? `${c.uses} ${c.uses === 1 ? "use" : "uses"}` : "";
}

/** The plain-text summary for a table cell's title: "Raphael (32 of 50 uses), Leonie". */
export function carriersText(list: readonly RunCarrier[]): string {
  return list.map((c) => { const uses = carrierUses(c); return uses ? `${c.unit.name} (${uses})` : c.unit.name; }).join(", ");
}
