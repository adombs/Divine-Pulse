/**
 * The Planner's shelf of builds: a plan kept under a name, for anyone in any run. A build carries what can suit
 * anyone; supports and notes belong to a person and stay behind. Here is what a unit can take of one. Nothing touches
 * the page, so it is tested on its own (scripts/test-builds.mjs).
 */
import type { UnitPlan } from "./api";
import { canTakeClass, type ClassCandidate } from "./planner.ts";
import type { Character, ReferenceData } from "./reference/types";

export interface Build {
  id: string;
  name: string;
  plan: UnitPlan;
}

/** Who a build is for: `has` are the arts and abilities the unit has learned, whatever the lists say. */
export interface BuildTaker {
  candidate: ClassCandidate;
  character: Character | undefined;
  has: ReadonlySet<string>;
}

export const buildPlan = (plan: UnitPlan): UnitPlan => ({ ...plan, supports: [], notes: "" });

/** Nothing in the plan that a build would carry. */
export const nothingToKeep = (p: UnitPlan): boolean =>
  !p.classes.length && !Object.keys(p.skills).length && !p.arts.length && !p.abilities.length && !p.equipment.length && !p.battalion;

/** The build already under a name, however it is capitalised. */
export const buildNamed = (builds: readonly Build[], name: string): Build | undefined => {
  const wanted = name.trim().toLowerCase();
  return wanted ? builds.find((b) => b.name.toLowerCase() === wanted) : undefined;
};

/** What a character learns on their own, and what a class teaches. */
const ofCharacter = (c: Character) => [...c.arts, ...c.abilities, ...c.personal].map((x) => x.name).concat(c.budding?.unlock ?? []);
const ofClass = (c: ReferenceData["classes"][number]) => [c.mastery_art, c.mastery_ability, ...c.abilities].filter((n): n is string => !!n);

/**
 * The build as this unit's plan, and what was left out because they can never have it: a class closed to them, or an
 * art or ability only others learn. What no list names rules nothing out, nor does a unit without a character.
 * `tidy` spells an ability the way plans do.
 */
export function fitBuild(build: Build, who: BuildTaker, data: ReferenceData | null, tidy: (name: string) => string): { plan: UnitPlan; left: string[] } {
  const closed = new Set((data?.classes ?? []).filter((c) => !canTakeClass(who.candidate, c)).map((c) => c.name));
  const others = new Set<string>();
  const own = new Set([...who.has].map(tidy));
  if (data && who.character) {
    for (const c of data.characters) for (const n of ofCharacter(c)) (c.key === who.character.key ? own : others).add(tidy(n));
    for (const c of data.classes) for (const n of ofClass(c)) (closed.has(c.name) ? others : own).add(tidy(n));
  }
  const left: string[] = [];
  const keep = (names: string[], out: (name: string) => boolean) => names.filter((n) => { if (out(n)) left.push(n); return !out(n); });
  const neverLearns = (n: string) => others.has(tidy(n)) && !own.has(tidy(n));
  const plan = buildPlan(build.plan);
  return {
    plan: { ...plan, classes: keep(plan.classes, (n) => closed.has(n)), abilities: keep(plan.abilities, neverLearns), arts: keep(plan.arts, neverLearns) },
    left,
  };
}

const count = (n: number, one: string, many = `${one}s`) => (n ? [`${n} ${n === 1 ? one : many}`] : []);

/** One line on what a build holds: "Brigand → Wyvern Lord", then the rest counted. */
export const buildSummary = (p: UnitPlan): { path: string; rest: string } => ({
  path: p.classes.join(" → "),
  rest: [
    ...count(Object.keys(p.skills).length, "skill rank"), ...count(p.abilities.length, "ability", "abilities"),
    ...count(p.arts.length, "combat art"), ...count(p.equipment.length, "item"), ...(p.battalion ? [p.battalion] : []),
  ].join(" · "),
});
