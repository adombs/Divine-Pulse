/**
 * Who in the run can take a class's exam now, for the class's card in the Archive: the Planner's own checks
 * (planProgress.ts) applied to every living unit. Pure, so it is tested on its own (scripts/test-class-takers.mjs).
 */
import type { Battle, Unit } from "./api";
import { canTakeClass } from "./planner.ts";
import { classCandidate, classNeeds } from "./planProgress.ts";
import type { Character, GameClass, SkillKey } from "./reference/types";

export interface ClassTaker {
  unit: Unit;
  /** The skill ranks not reached yet (any one of them, for a class that takes any). */
  missing: { skill: SkillKey; rank: string }[];
  /** The unit's level in its last finished battle, when known. */
  level?: number;
  /** Whether the level is under the class's; false when either is unknown. */
  levelShort: boolean;
}

export interface ClassTakers {
  /** In the class now, or mastered it. */
  has: { unit: Unit; mastered: boolean }[];
  /** Could take the exam today. */
  ready: ClassTaker[];
  /** One step away: one skill rank (or any one, for a class that takes any), or the level. */
  short: ClassTaker[];
}

export interface TakerLookup {
  characterKey: (u: Unit) => string | null;
  character: (u: Unit) => Character | undefined;
  levelOf: (u: Unit) => number | undefined;
}

/** Each unit's level in the last finished battle it was in. */
export function lastLevels(battles: readonly Battle[]): Map<string, number> {
  const out = new Map<string, number>();
  const done = battles.filter((b) => b.ended_at && !b.active).sort((a, b) => a.started_at.localeCompare(b.started_at));
  for (const b of done) for (const u of b.units) if (!u.guest) out.set(u.key, u.level);
  return out;
}

/** The run's living units in the army, grouped by how close each is to the class; the rest are left out. */
export function classTakers(units: readonly Unit[], cls: GameClass, lookup: TakerLookup): ClassTakers {
  const out: ClassTakers = { has: [], ready: [], short: [] };
  const byName = (a: { unit: Unit }, b: { unit: Unit }) => a.unit.name.localeCompare(b.unit.name);
  for (const unit of units) {
    if (unit.death || unit.in_army === false || unit.on_roster === false) continue;
    const mastered = (unit.mastered_classes ?? []).includes(cls.name);
    if (unit.class_name === cls.name || mastered) {
      out.has.push({ unit, mastered });
      continue;
    }
    // A class with no exam (Dancer, Noble, Commoner) is given by the story, not taken.
    if (!cls.level && !cls.requirements.length) continue;
    if (!canTakeClass(classCandidate(unit, lookup.characterKey(unit), lookup.character(unit)), cls)) continue;
    const needs = classNeeds(unit, cls);
    const level = lookup.levelOf(unit);
    const levelShort = level !== undefined && cls.level !== null && level < cls.level;
    // A class that takes any one rank is one step away however many it lists.
    const steps = (needs.ready ? 0 : cls.requirement_any ? 1 : needs.missing.length) + (levelShort ? 1 : 0);
    const taker = { unit, missing: needs.missing, level, levelShort };
    if (steps === 0) out.ready.push(taker);
    else if (steps === 1) out.short.push(taker);
  }
  out.has.sort(byName);
  out.ready.sort(byName);
  out.short.sort(byName);
  return out;
}
