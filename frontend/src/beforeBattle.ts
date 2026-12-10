/**
 * The Roster's Before battle check: what to sort out before deploying, unit by unit. Weapons and items about to run
 * out, no healing item carried, a battalion low on endurance, and a planned class whose exam is in reach. It reads the
 * roster as the game was last read, and each unit's level from the last battle it was in (the roster doesn't keep
 * one). Units that fell, and units no longer in the army, are left out. Nothing here touches the page, so it is tested
 * on its own (scripts/test-before-battle.mjs).
 */
import type { Unit } from "./api";
import { teamPlanRow } from "./planProgress.ts";
import type { Character, GameClass } from "./reference/types";

/** The limits the player can change: a weapon or item at or under this many uses, a battalion at or under this share. */
export interface BeforeBattleLimits {
  usesAtMost: number;
  /** Percent of the battalion's full endurance. */
  endurancePercent: number;
}

export const DEFAULT_LIMITS: BeforeBattleLimits = { usesAtMost: 5, endurancePercent: 30 };

/** The items that restore HP in battle. */
export const HEALING_ITEMS = ["Vulnerary", "Concoction", "Elixir"] as const;

export type CheckKind = "uses" | "healing" | "battalion" | "exam" | "exam-level" | "level";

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
}

/** "heavy_armor" as "Heavy Armor". */
const skillName = (skill: string) => skill.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** Whether a unit is one to deploy: alive and in the army. */
const deployable = (u: Unit) => !u.death && u.in_army !== false && u.on_roster !== false;

const usesLine = (u: Unit, limits: BeforeBattleLimits): CheckLine[] =>
  // Spells come back after every battle, and equipment has no uses.
  (u.inventory ?? [])
    .filter((i) => (i.kind === "weapon" || i.kind === "item") && i.full !== null && i.full > 0 && i.uses < i.full && i.uses <= limits.usesAtMost)
    .map((i) => ({ kind: "uses" as const, text: i.uses === 0 ? `${i.name} is used up` : `${i.name}: ${i.uses} of ${i.full} uses left` }));

/** Each unit with something to sort out, in the order given, with its lines. */
export function beforeBattleChecks(units: readonly Unit[], lookup: BeforeBattleLookup, limits: BeforeBattleLimits = DEFAULT_LIMITS): UnitChecks[] {
  const healing = new Set<string>(HEALING_ITEMS);
  return units.filter(deployable).flatMap((u) => {
    const lines: CheckLine[] = [...usesLine(u, limits)];

    // An inventory that was never read says nothing; one that was, with no healing item in it, does.
    if (u.inventory && !u.inventory.some((i) => healing.has(i.name) && i.uses > 0)) lines.push({ kind: "healing", text: "No healing item (Vulnerary, Concoction or Elixir)" });

    const full = u.battalion ? lookup.battalionEndurance(u) : undefined;
    const left = u.battalion_endurance;
    if (u.battalion && full && left !== null && left !== undefined && (100 * left) / full <= limits.endurancePercent) {
      lines.push({ kind: "battalion", text: left <= 0 ? `${u.battalion} has no endurance left` : `${u.battalion}: ${left} of ${full} endurance` });
    }

    if (u.plan) {
      const row = teamPlanRow(u, u.plan, lookup.characterKey(u), lookup.character(u), lookup.classes, lookup.tidy);
      if (row.nextClass && row.cls && row.possible) {
        const level = lookup.levelOf(u);
        const needLevel = row.cls.level ?? 0;
        const levelOk = level === undefined || level >= needLevel;
        if (row.needs.ready && levelOk) {
          lines.push({ kind: "exam", text: `Can take the ${row.nextClass} exam` });
        } else if (row.needs.ready) {
          lines.push({ kind: "exam-level", text: `Skill ranks ready for ${row.nextClass}; level ${level} of ${needLevel}` });
        } else if (level !== undefined && needLevel > 0 && level >= needLevel) {
          const missing = row.needs.missing.map((m) => `${skillName(m.skill)} ${m.rank}`);
          lines.push({ kind: "level", text: `Level for ${row.nextClass} reached; still needs ${row.cls.requirement_any ? missing.join(" or ") : missing.join(", ")}` });
        }
      }
    }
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
  };
}
