/**
 * What a plan still needs, unit by unit, without React: the checks the Planner marks as met or learned, and the
 * Team plan overview that lists them for the whole roster. Both read them from here, so they can't disagree
 * (scripts/test-plan-progress.mjs).
 */
import type { Unit, UnitPlan } from "./api";
import { canTakeClass, reaches, type ClassCandidate } from "./planner.ts";
import type { Battalion, Character, GameClass, SkillKey } from "./reference/types";

/** A unit's own skill ranks, the part of a unit the checks read. */
type Skills = Unit["skills"];

/** Whether the unit's current rank in a skill reaches a rank. */
export const skillReached = (skills: Skills, skill: SkillKey, rank: string): boolean => reaches(skills?.[skill]?.rank, rank);

/** The unit as `canTakeClass` wants to know it. `character` is its Characters page entry, when there is one. */
export function classCandidate(unit: Unit, key: string | null, character: Character | undefined): ClassCandidate {
  return {
    key,
    gender: unit.gender || (character && character.gender !== "Either" ? character.gender : ""),
    house: character?.house,
    startClass: character?.start_class,
    has: [unit.class_name, ...(unit.mastered_classes ?? [])],
  };
}

/** The combat arts the unit has equipped or learned. */
export const learnedArts = (unit: Unit): Set<string> => new Set([...(unit.combat_arts ?? []), ...(unit.learned_arts ?? [])]);

/** The abilities the unit has, equipped or learned, with names tidied the way the plan writes them. */
export const learnedAbilities = (unit: Unit, tidy: (name: string) => string): Set<string> =>
  new Set([unit.personal_ability, ...unit.abilities, ...(unit.learned_abilities ?? [])].map(tidy));

/** How many of the plan's skill targets the unit has reached. */
export function skillTargets(unit: Unit, plan: UnitPlan): { reached: number; total: number; left: SkillKey[] } {
  const keys = (Object.keys(plan.skills) as SkillKey[]).filter((k) => plan.skills[k]);
  const left = keys.filter((k) => !skillReached(unit.skills, k, plan.skills[k]!));
  return { reached: keys.length - left.length, total: keys.length, left };
}

/** What the planned battalion asks of the unit's Authority. */
export interface BattalionNeed {
  battalion: string;
  /** The Authority rank it asks for. */
  needed: string;
  /** The unit's Authority rank now; "" when it has none. */
  now: string;
  met: boolean;
}

/**
 * Whether the unit can lead its planned battalion. Null when there is no planned battalion, or its Authority rank isn't
 * known (no game files, or an import read before the rank was kept): nothing is said then.
 */
export function battalionReady(unit: Unit, plan: UnitPlan, battalions: readonly Battalion[] | undefined): BattalionNeed | null {
  if (!plan.battalion) return null;
  const needed = battalions?.find((b) => b.name === plan.battalion)?.authority;
  if (!needed) return null;
  const now = unit.skills?.authority?.rank ?? "";
  return { battalion: plan.battalion, needed, now, met: skillReached(unit.skills, "authority", needed) };
}

/** What a class asks of the unit's skills now. */
export interface ClassNeeds {
  /** The skill ranks asked for that aren't reached yet. */
  missing: { skill: SkillKey; rank: string }[];
  /** Whether the skill ranks are enough: all of them, or any one when the class takes any. */
  ready: boolean;
}

export function classNeeds(unit: Unit, c: GameClass): ClassNeeds {
  const missing = c.requirements.filter((r) => !skillReached(unit.skills, r.skill, r.rank));
  const ready = c.requirement_any ? missing.length < c.requirements.length || c.requirements.length === 0 : missing.length === 0;
  return { missing: ready ? [] : missing, ready };
}

/** One unit's line in the Team plan overview. */
export interface TeamPlanRow {
  unit: Unit;
  /** The first planned class the unit isn't in or hasn't mastered; null when none is left. */
  nextClass: string | null;
  /** The class's data, when the game files are imported. */
  cls: GameClass | null;
  /** Whether the unit could ever take that class (gender, owner, house). */
  possible: boolean;
  needs: ClassNeeds;
  skills: { reached: number; total: number; left: SkillKey[] };
  arts: { reached: number; total: number };
  abilities: { reached: number; total: number };
  /** The planned battalion's Authority, when it is known. */
  battalion: BattalionNeed | null;
  /** How many things still stand between the unit and its plan; fewer means closer to done. */
  left: number;
}

/**
 * Reads a unit's plan against the unit. `classes` are the game's classes; `tidy` cleans ability names; `battalions` are
 * the game's battalions, for the planned one's Authority.
 */
export function teamPlanRow(
  unit: Unit,
  plan: UnitPlan,
  key: string | null,
  character: Character | undefined,
  classes: readonly GameClass[],
  tidy: (name: string) => string,
  battalions?: readonly Battalion[],
): TeamPlanRow {
  const mastered = new Set(unit.mastered_classes ?? []);
  const nextClass = plan.classes.find((n) => n !== unit.class_name && !mastered.has(n)) ?? null;
  const cls = nextClass ? classes.find((c) => c.name === nextClass) ?? null : null;
  const possible = !cls || canTakeClass(classCandidate(unit, key, character), cls);
  const needs = cls && possible ? classNeeds(unit, cls) : { missing: [], ready: !!cls && possible };
  const skills = skillTargets(unit, plan);
  const arts = learnedArts(unit);
  const abilities = learnedAbilities(unit, tidy);
  const artsLeft = plan.arts.filter((a) => !arts.has(a)).length;
  const abilitiesLeft = plan.abilities.filter((a) => !abilities.has(a)).length;
  // Taking the class is a step of its own, so a unit that is ready for it still has one left. A class that takes any one
  // of several ranks needs only one of them.
  const classLeft = !nextClass ? 0 : cls?.requirement_any ? 1 : Math.max(1, needs.missing.length);
  const battalion = battalionReady(unit, plan, battalions);
  // An unmet Authority that is already a skill target counts once, as that target.
  const authorityLeft = battalion && !battalion.met && !skills.left.includes("authority") ? 1 : 0;
  return {
    unit, nextClass, cls, possible, needs, skills, battalion,
    arts: { reached: plan.arts.length - artsLeft, total: plan.arts.length },
    abilities: { reached: plan.abilities.length - abilitiesLeft, total: plan.abilities.length },
    left: classLeft + skills.left.length + artsLeft + abilitiesLeft + authorityLeft,
  };
}

/**
 * Whether the unit can take its next planned class now: its skill ranks are enough and so is its level (from the last
 * recorded battle). "unknown" when the ranks are enough but no recorded battle gives a level the class asks for. The
 * Team plan and Before battle both ask this, so they can't disagree.
 */
export function examNow(row: Pick<TeamPlanRow, "cls" | "possible" | "needs">, level: number | undefined): "yes" | "no" | "unknown" {
  if (!row.cls || !row.possible || !row.needs.ready) return "no";
  if (!row.cls.level) return "yes";
  return level === undefined ? "unknown" : level >= row.cls.level ? "yes" : "no";
}

/** Closest to done first, the finished last; ties keep the order given. */
export function closestToDone<T extends { left: number }>(rows: readonly T[]): T[] {
  return rows.map((r, i) => [r, i] as const)
    .sort(([a, i], [b, j]) => Number(a.left === 0) - Number(b.left === 0) || a.left - b.left || i - j)
    .map(([r]) => r);
}
