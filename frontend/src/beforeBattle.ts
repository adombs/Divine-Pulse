/**
 * The Roster's Before battle check: what to sort out before deploying, unit by unit. Weapons and items about to run
 * out, no healing item carried, a weapon the unit's skill rank is still too low for, a battalion low on endurance, and a
 * planned class whose exam it can take now (what a class still needs is the Team plan's); and, for the army as a whole, nobody able to heal. It reads the
 * roster as the game was last read, and each unit's level from the last battle it was in (the roster doesn't keep
 * one). Units that fell, and units no longer in the army, are left out. Nothing here touches the page, so it is tested
 * on its own (scripts/test-before-battle.mjs).
 */
import type { Unit } from "./api";
import { belowRank, lowOnUses, SKILL_OF } from "./armory.ts";
import { examNow, teamPlanRow } from "./planProgress.ts";
import type { Character, GameClass } from "./reference/types";

/**
 * The limits the player can change: a weapon at or under this many uses, a battalion at or under this share,
 * whether to check weapon ranks and healing, and whether to say what changed since the last battle.
 */
export interface BeforeBattleLimits {
  usesAtMost: number;
  /** Percent of the battalion's full endurance. */
  endurancePercent: number;
  /** Flag weapons a unit's skill rank is below. */
  ranks: boolean;
  /** Say who carries no healing item, or once when nobody in the army can heal. */
  armyHealing: boolean;
  /** A line per unit on what changed since the last battle started: not a thing to sort out, so it isn't counted. */
  since: boolean;
}

export const DEFAULT_LIMITS: BeforeBattleLimits = { usesAtMost: 5, endurancePercent: 30, ranks: true, armyHealing: true, since: true };

/** The items that restore HP in battle. */
export const HEALING_ITEMS = ["Vulnerary", "Concoction", "Elixir"] as const;

/** The spells that restore HP. */
export const HEALING_SPELLS = ["Heal", "Recover", "Physic", "Fortify"] as const;

export type CheckKind = "uses" | "healing" | "rank" | "battalion" | "exam" | "since";

export interface CheckLine {
  kind: CheckKind;
  text: string;
}

export interface UnitChecks {
  unit: Unit;
  lines: CheckLine[];
}

/** What the checks need besides the units, passed in to keep this pure. */
export interface BeforeBattleLookup {
  character: (u: Unit) => Character | undefined;
  characterKey: (u: Unit) => string | null;
  classes: readonly GameClass[];
  tidy: (name: string) => string;
  /** A battalion's full endurance, or undefined when the import doesn't know it. */
  battalionEndurance: (u: Unit) => number | undefined;
  /** The unit's level in the last recorded battle it was in, or undefined. */
  levelOf: (u: Unit) => number | undefined;
  /** The rank a weapon needs, by name (the reference's items), or undefined when it isn't known. */
  rankOf?: (name: string) => string | undefined;
  /** An item's full uses by name (the reference's), or undefined: the game doesn't keep them with it. */
  fullOf?: (name: string) => number | undefined;
  /** What changed for the unit since the last battle started, as one line, or null (sinceLastBattle.ts). */
  sinceOf?: (u: Unit) => string | null;
}

/** The lines that are things to sort out: all but Since the last battle. */
export const countsAsThing = (line: CheckLine) => line.kind !== "since";

/** "heavy_armor" as "Heavy Armor". */
const skillName = (skill: string) => skill.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** Whether a unit is one to deploy: alive and in the army. */
const deployable = (u: Unit) => !u.death && u.in_army !== false && u.on_roster !== false;

const usesLine = (u: Unit, limits: BeforeBattleLimits, fullOf: BeforeBattleLookup["fullOf"]): CheckLine[] =>
  // Spells come back after every battle, and equipment has no uses.
  (u.inventory ?? []).flatMap((i) => {
    const full = i.full ?? (i.kind === "item" ? fullOf?.(i.name) : null);
    return lowOnUses(i, full, limits.usesAtMost)
      ? [{ kind: "uses" as const, text: i.uses === 0 ? `${i.name} is used up` : `${i.name}: ${i.uses} of ${full} uses left` }]
      : [];
  });

/** "Steel Sword needs Sword D (now E+)", for each weapon the unit's rank is still below. */
const rankLines = (u: Unit, rankOf: (name: string) => string | undefined): CheckLine[] =>
  (u.inventory ?? []).flatMap((i) => {
    const need = i.kind === "weapon" ? rankOf(i.name) : undefined;
    if (!need || !belowRank(u, i.weapon, need)) return [];
    const skill = SKILL_OF[i.weapon!];
    const has = u.skills?.[skill]?.rank;
    return [{ kind: "rank" as const, text: `${i.name} needs ${skillName(skill)} ${need} (now ${has})` }];
  });

/**
 * The army's own line: nobody alive in the army carries a healing item with uses left or knows a healing spell. Null
 * when someone can heal, when the check is off, or when no inventory was read (then nothing is known).
 */
export function armyHealingLine(units: readonly Unit[], limits: BeforeBattleLimits = DEFAULT_LIMITS): CheckLine | null {
  if (!limits.armyHealing) return null;
  const army = units.filter((u) => deployable(u) && u.inventory);
  if (!army.length) return null;
  const items = new Set<string>(HEALING_ITEMS);
  const spells = new Set<string>(HEALING_SPELLS);
  const canHeal = army.some((u) => u.inventory!.some((i) => (i.kind === "spell" ? spells.has(i.name) : items.has(i.name) && i.uses > 0)));
  return canHeal ? null : { kind: "healing", text: "Nobody carries a healing item or knows a healing spell" };
}

/**
 * The units' lines once the army's own line says nobody can heal: each unit's "No healing item" would only repeat it, so
 * those go, and a unit with nothing else to sort out is left out.
 */
export function withoutArmyHealing(checks: readonly UnitChecks[]): UnitChecks[] {
  return checks.map((c) => ({ ...c, lines: c.lines.filter((l) => l.kind !== "healing") })).filter((c) => c.lines.length > 0);
}

/** Each unit with something to sort out, in the order given, with its lines. */
export function beforeBattleChecks(units: readonly Unit[], lookup: BeforeBattleLookup, limits: BeforeBattleLimits = DEFAULT_LIMITS): UnitChecks[] {
  const healing = new Set<string>(HEALING_ITEMS);
  return units.filter(deployable).flatMap((u) => {
    const lines: CheckLine[] = [...usesLine(u, limits, lookup.fullOf)];

    // An inventory that was never read says nothing; one that was, with no healing item in it, does.
    if (limits.armyHealing && u.inventory && !u.inventory.some((i) => healing.has(i.name) && i.uses > 0)) lines.push({ kind: "healing", text: "No healing item" });

    if (limits.ranks && lookup.rankOf) lines.push(...rankLines(u, lookup.rankOf));

    const full = u.battalion ? lookup.battalionEndurance(u) : undefined;
    const left = u.battalion_endurance;
    if (u.battalion && full && left !== null && left !== undefined && (100 * left) / full <= limits.endurancePercent) {
      lines.push({ kind: "battalion", text: left <= 0 ? `${u.battalion} has no endurance left` : `${u.battalion}: ${left} of ${full} endurance` });
    }

    if (u.plan) {
      const row = teamPlanRow(u, u.plan, lookup.characterKey(u), lookup.character(u), lookup.classes, lookup.tidy);
      if (row.nextClass && examNow(row, lookup.levelOf(u)) === "yes") lines.push({ kind: "exam", text: `Can take the ${row.nextClass} exam` });
    }
    const since = limits.since ? lookup.sinceOf?.(u) : null;
    if (since) lines.push({ kind: "since", text: since });
    return lines.length ? [{ unit: u, lines }] : [];
  });
}

/** Limits as saved, each kept within sense, or the defaults. */
export function readLimits(saved: unknown): BeforeBattleLimits {
  const s = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {};
  const num = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  return {
    usesAtMost: num(s.usesAtMost, DEFAULT_LIMITS.usesAtMost, 0, 99),
    endurancePercent: num(s.endurancePercent, DEFAULT_LIMITS.endurancePercent, 0, 100),
    ranks: typeof s.ranks === "boolean" ? s.ranks : DEFAULT_LIMITS.ranks,
    armyHealing: typeof s.armyHealing === "boolean" ? s.armyHealing : DEFAULT_LIMITS.armyHealing,
    since: typeof s.since === "boolean" ? s.since : DEFAULT_LIMITS.since,
  };
}
