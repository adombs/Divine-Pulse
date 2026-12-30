/**
 * What the run has of the Archive's general entries: who carries each weapon or item, and who leads each battalion.
 * Only living units on the Roster, as the game was last read (the convoy isn't read). Pure, so it is tested on its own
 * (scripts/test-archive-run.mjs); the Archive's Weapons, Items and Battalions tabs show it.
 */
import type { Unit } from "./api";
import { rankIndex, reaches } from "./planner.ts";
import { onRoster } from "./roster.ts";
import type { Ranked, SkillKey } from "./reference/types";

export interface RunCarrier {
  unit: Unit;
  uses: number;
  /** Full uses; null when the item has none to count. */
  full: number | null;
}

/** Living, and still one of the units the Roster shows: someone who left the army can't be opened there. */
const alive = (u: Unit) => !u.death && onRoster(u);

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

/** What a unit has learned, by kind: combat arts (equipped or learned), abilities (likewise) or spells it carries. */
export type LearnedKind = "art" | "ability" | "spell";

/**
 * The names of what the unit has of a kind. Ability names go through `tidy` ("Lance Prowess LV 2" as the plan writes
 * it), so pass the same to compare reference names.
 */
export function unitLearned(unit: Unit, kind: LearnedKind, tidy: (name: string) => string = (s) => s): Set<string> {
  if (kind === "art") return new Set([...(unit.combat_arts ?? []), ...(unit.learned_arts ?? [])]);
  if (kind === "spell") return new Set((unit.inventory ?? []).filter((i) => i.kind === "spell").map((i) => i.name));
  return new Set([unit.personal_ability, ...(unit.abilities ?? []), ...(unit.learned_abilities ?? [])].filter(Boolean).map(tidy));
}

/**
 * Each art, ability or spell the run's living units have, by name (tidied for abilities), with who has it by name.
 * Only units whose learned lists were read from the game count, so an older run without them shows nothing.
 */
export function learnersByName(units: readonly Unit[], kind: LearnedKind, tidy: (name: string) => string = (s) => s): Map<string, Unit[]> {
  const out = new Map<string, Unit[]>();
  const read = (u: Unit) => (kind === "art" ? u.learned_arts !== undefined : kind === "ability" ? u.learned_abilities !== undefined : u.inventory !== undefined);
  for (const unit of units.filter(alive).filter(read)) {
    for (const name of unitLearned(unit, kind, tidy)) out.set(name, [...(out.get(name) ?? []), unit]);
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** The next entry a unit learns from a character's ranked list: its name, the skill and rank it needs, and the rank now. */
export interface NextLearned {
  name: string;
  skill: SkillKey;
  rank: string;
  now: string | null;
}

/**
 * Of a character's arts, abilities or one school's spells (learned at skill ranks), the one the unit learns next: not
 * had yet and its rank not reached, the lowest rank first (then the list's order). Entries with no skill (a class's
 * mastery) don't count. `skill` names the school for a spell list, whose entries carry none.
 */
export function nextLearned(
  list: readonly Ranked[],
  has: ReadonlySet<string>,
  skills: Unit["skills"],
  tidy: (name: string) => string = (s) => s,
  skill?: SkillKey,
): NextLearned | null {
  let best: { entry: NextLearned; at: number; i: number } | null = null;
  list.forEach((r, i) => {
    const s = (r.skill || skill) as SkillKey | undefined;
    if (!s || has.has(tidy(r.name))) return;
    const now = skills?.[s]?.rank ?? null;
    if (reaches(now, r.rank)) return;
    const at = rankIndex(r.rank);
    if (!best || at < best.at) best = { entry: { name: r.name, skill: s, rank: r.rank, now }, at, i };
  });
  return best ? (best as { entry: NextLearned }).entry : null;
}
