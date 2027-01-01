/**
 * The army's armory: every weapon, item and piece of equipment its living units carry, grouped by kind, with who
 * carries each, the uses left of full, and whether the carrier's skill rank is below what the weapon needs. Pure, so it
 * is tested on its own (scripts/test-armory.mjs); the Roster's Armory window shows it. Only what the game was last read
 * with: the convoy isn't read, and learned spells aren't carried, so they're left out.
 */
import type { InventoryItem, Unit } from "./api";
import { featuresOf } from "./games.ts";
import { WEAPON_RANKS } from "./reference/weaponRanks.ts";
import type { SkillKey } from "./reference/types";

export type ArmoryGroup = "sword" | "lance" | "axe" | "bow" | "gauntlets" | "magic" | "tome" | "staff" | "stone" | "weapon" | "item" | "equipment" | "other";

export const GROUP_LABEL: Record<ArmoryGroup, string> = {
  sword: "Swords",
  lance: "Lances",
  axe: "Axes",
  bow: "Bows",
  gauntlets: "Gauntlets",
  magic: "Magic weapons",
  tome: "Tomes",
  staff: "Staves",
  stone: "Stones",
  weapon: "Other weapons",
  item: "Items",
  equipment: "Equipment",
  other: "Other",
};

const GROUP_ORDER = Object.keys(GROUP_LABEL) as ArmoryGroup[];

/** The skill a weapon type is ranked in. */
export const SKILL_OF: Record<string, SkillKey> = { sword: "sword", lance: "lance", axe: "axe", bow: "bow", gauntlets: "brawling", reason: "reason", faith: "faith", dark: "reason" };

export interface ArmoryCarrier {
  unit: Unit;
  uses: number;
  /** Full uses; null when the item has none to count (equipment, some items). */
  full: number | null;
  equipped: boolean;
  /** The carrier's rank in the weapon's skill is below the rank it needs, so they can't wield it. */
  belowRank: boolean;
  /** About to run out (lowOnUses). */
  low: boolean;
  /** Never runs out (Awakening's Falchion), so there are no uses to count. */
  endless: boolean;
}

export interface ArmoryEntry {
  name: string;
  group: ArmoryGroup;
  /** The rank the weapon needs, when the reference knows it. */
  rank: string | null;
  carriers: ArmoryCarrier[];
}

export interface ArmorySection {
  group: ArmoryGroup;
  entries: ArmoryEntry[];
}

/**
 * Whether something carried is about to run out: a weapon at or under the limit (and not full), an item on its last use.
 * `full` is what it holds when new; without it nothing is said.
 */
export function lowOnUses(i: Pick<InventoryItem, "kind" | "uses">, full: number | null | undefined, usesAtMost: number): boolean {
  if (!full || i.uses >= full) return false;
  if (i.kind === "weapon") return i.uses <= usesAtMost;
  return i.kind === "item" && i.uses <= Math.min(1, usesAtMost);
}

export type ArmoryFilter = "all" | "low" | "below-rank";

function groupOf(i: InventoryItem): ArmoryGroup {
  if (i.kind === "item") return "item";
  if (i.kind === "equipment" || i.kind === "other") return i.kind;
  switch (i.weapon) {
    case "sword": case "lance": case "axe": case "bow": case "gauntlets": case "tome": case "staff": case "stone": return i.weapon;
    case "reason": case "faith": case "dark": return "magic";
    default: return "weapon";
  }
}

const rankIndex = (rank: string | null | undefined) => WEAPON_RANKS.findIndex((r) => r === rank);

/** Whether `unit` is below the rank `need` in the skill for `weapon`; unknown ranks are never "below". */
export function belowRank(unit: Unit, weapon: string | null | undefined, need: string | null | undefined): boolean {
  const skill = weapon ? SKILL_OF[weapon] : undefined;
  const has = skill ? unit.skills?.[skill]?.rank : undefined;
  const needAt = rankIndex(need);
  const hasAt = rankIndex(has);
  return needAt > 0 && hasAt >= 0 && hasAt < needAt;
}

/**
 * The armory of `units` (dead ones are left out). `rankOf` gives a weapon's required rank by name (the reference's
 * items), `usesAtMost` the low-uses limit (the Before battle check's), and `fullOf` an item's full uses, which the game
 * doesn't keep with it. `filter` keeps only the carriers that match.
 */
export function armory(units: readonly Unit[], rankOf: (name: string) => string | undefined, usesAtMost: number, filter: ArmoryFilter = "all", fullOf: (name: string) => number | undefined = () => undefined): ArmorySection[] {
  const entries = new Map<string, ArmoryEntry>();
  for (const unit of units) {
    if (unit.death) continue;
    const { reference } = featuresOf(unit);
    for (const i of unit.inventory ?? []) {
      // What the reference can't name is left out; a game without one lists what it doesn't know (a forged weapon) too.
      if (i.kind === "spell" || (i.kind === "other" && reference)) continue;
      const group = groupOf(i);
      const id = `${group}:${i.name}`;
      const rank = group === "item" || group === "equipment" || group === "other" ? null : rankOf(i.name) ?? null;
      const entry = entries.get(id) ?? { name: i.name, group, rank, carriers: [] };
      entries.set(id, entry);
      const full = i.full ?? (i.kind === "item" ? fullOf(i.name) ?? null : null);
      const low = lowOnUses(i, full, usesAtMost);
      const carrier: ArmoryCarrier = { unit, uses: i.uses, full, equipped: !!i.equipped, belowRank: belowRank(unit, i.weapon, rank), low, endless: !reference && !full };
      if (filter === "low" && !carrier.low) continue;
      if (filter === "below-rank" && !carrier.belowRank) continue;
      entry.carriers.push(carrier);
    }
  }
  const sections = new Map<ArmoryGroup, ArmoryEntry[]>();
  for (const e of entries.values()) {
    if (!e.carriers.length) continue;
    e.carriers.sort((a, b) => a.uses - b.uses || a.unit.name.localeCompare(b.unit.name));
    sections.set(e.group, [...(sections.get(e.group) ?? []), e]);
  }
  return GROUP_ORDER.filter((g) => sections.has(g)).map((group) => ({
    group,
    entries: sections.get(group)!.sort((a, b) => rankIndex(a.rank) - rankIndex(b.rank) || a.name.localeCompare(b.name)),
  }));
}

/** The total for an entry: "61 / 120" uses, "5" when a full count isn't known, "" for what has none to count. */
export function entryTotal(e: ArmoryEntry): string {
  if (e.group === "equipment" || e.carriers.every((c) => c.endless)) return "";
  const uses = e.carriers.reduce((n, c) => n + c.uses, 0);
  const known = e.carriers.every((c) => c.full !== null && c.full > 0);
  return known ? `${uses} / ${e.carriers.reduce((n, c) => n + (c.full ?? 0), 0)}` : String(uses);
}

/** How many of the sections' carriers match: what a filter would show. */
export const carrierCount = (sections: readonly ArmorySection[]): number => sections.reduce((n, s) => n + s.entries.reduce((m, e) => m + e.carriers.length, 0), 0);
