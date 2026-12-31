/**
 * A unit's plan as Export Team shares it (#649): what is planned, with what the unit already has marked, for the
 * Planned builds picture and its text. The checks are the Planner's own (planProgress.ts). Supports carry no mark: the
 * run's support ranks aren't known here. Pure; tested by scripts/test-planned-build.mjs.
 */
import { EMPTY_PLAN, type Unit } from "./api.ts";
import { parseNotes } from "./planner.ts";
import { learnedAbilities, learnedArts, skillReached } from "./planProgress.ts";
import type { SkillKey } from "./reference/types";
import { markdownText, textHeading, type TeamTextFormat, type TeamTextHeading } from "./teamText.ts";

/** One planned thing, and whether the unit has it already. */
export interface BuildLine {
  name: string;
  have: boolean;
}

export interface PlannedBuild {
  key: string;
  name: string;
  className: string;
  classes: BuildLine[];
  /** `now`: the unit's rank today, "" when it has none. */
  skills: (BuildLine & { skill: SkillKey; rank: string; now: string })[];
  abilities: BuildLine[];
  arts: BuildLine[];
  equipment: BuildLine[];
  battalion: BuildLine | null;
  supports: { name: string; rank: string }[];
  /** The plan's notes as plain text; "" unless they were asked for. */
  notes: string;
  /** How many of the planned things the unit has, supports and notes apart. */
  reached: number;
  total: number;
}

export interface BuildLookups {
  /** A support partner's name by Characters page key. */
  nameOf: (key: string) => string;
  /** Cleans an ability's name, as the plan writes it. */
  tidy: (name: string) => string;
  /** The skills' names, in the order to list them (reference/types.ts `SKILL_LABEL`). */
  skillLabels: Readonly<Record<SkillKey, string>>;
  /** Whether the notes come along. */
  notes: boolean;
}

/** The unit's planned build, or null when there is nothing of it to show. */
export function plannedBuild(unit: Unit, { nameOf, tidy, skillLabels, notes }: BuildLookups): PlannedBuild | null {
  if (!unit.plan) return null;
  const plan = { ...EMPTY_PLAN, ...unit.plan };
  const mark = (names: readonly string[], have: ReadonlySet<string>): BuildLine[] => names.map((name) => ({ name, have: have.has(name) }));
  const classes = mark(plan.classes, new Set([unit.class_name, ...(unit.mastered_classes ?? [])]));
  const skills = (Object.keys(skillLabels) as SkillKey[]).filter((k) => plan.skills[k]).map((k) => ({
    skill: k, name: skillLabels[k], rank: plan.skills[k]!, now: unit.skills?.[k]?.rank ?? "", have: skillReached(unit.skills, k, plan.skills[k]!),
  }));
  const abilities = mark(plan.abilities, learnedAbilities(unit, tidy));
  const arts = mark(plan.arts, learnedArts(unit));
  const equipment = mark(plan.equipment, new Set([...(unit.inventory ?? []).map((i) => i.name), ...(unit.accessory ? [unit.accessory] : [])]));
  const battalion = plan.battalion ? { name: plan.battalion, have: unit.battalion === plan.battalion } : null;
  const supports = plan.supports.map((s) => ({ name: nameOf(s.partner), rank: s.rank }));
  const text = notes ? parseNotes(plan.notes).map((p) => ("link" in p ? p.link.label : p.text)).join("").trim() : "";
  const all = [...classes, ...skills, ...abilities, ...arts, ...equipment, ...(battalion ? [battalion] : [])];
  if (!all.length && !supports.length && !text) return null;
  return {
    key: unit.key, name: unit.name, className: unit.class_name, classes, skills, abilities, arts, equipment, battalion, supports,
    notes: text, reached: all.filter((l) => l.have).length, total: all.length,
  };
}

/** What the unit has and what it has not, as "3 of 9"; "" when only supports or notes are planned. */
export const buildProgress = (b: Pick<PlannedBuild, "reached" | "total">): string => (b.total ? `${b.reached} of ${b.total}` : "");

const tick = (line: BuildLine, text = line.name) => (line.have ? `${text} ✓` : text);

function parts(b: PlannedBuild, name: (text: string) => string): [string, string][] {
  const lines = (list: readonly BuildLine[], join = ", ") => list.map((l) => tick(l, name(l.name))).join(join);
  const out: [string, string][] = [
    ["Class path", lines(b.classes, " → ")],
    ["Skills", b.skills.map((s) => tick(s, `${s.name} ${s.rank}`)).join(", ")],
    ["Abilities", lines(b.abilities)],
    ["Combat Arts", lines(b.arts)],
    ["Equipment", lines(b.equipment)],
    ["Battalion", b.battalion ? tick(b.battalion, name(b.battalion.name)) : ""],
    ["Supports", b.supports.map((s) => `${name(s.name)} ${s.rank}`).join(", ")],
    // On one line, so a note's own lines can't break out of the list.
    ["Notes", name(b.notes.replace(/\s*\n\s*/g, " / "))],
  ];
  return out.filter(([, text]) => text);
}

/** The builds as one block of text, in the order given, a blank line between them. */
export function buildsAsText(heading: TeamTextHeading, builds: readonly PlannedBuild[], format: TeamTextFormat): string {
  const markdown = format === "markdown";
  const head = textHeading({ ...heading, run: `${heading.run}: planned builds` }, format);
  const anyHave = builds.some((b) => b.reached > 0);
  const blocks = builds.map((b) => {
    const progress = buildProgress(b);
    if (!markdown) return [[b.name, b.className || "No class", progress].filter(Boolean).join(" · "), ...parts(b, (t) => t).map(([l, t]) => `${l}: ${t}`)].join("\n");
    const title = `### ${markdownText(b.name)}: ${markdownText(b.className || "No class")}${progress ? ` (${progress})` : ""}`;
    return [title, ...parts(b, markdownText).map(([l, t]) => `- **${l}:** ${t}`)].join("\n");
  });
  return [[...head, ...(anyHave ? ["✓ has it already"] : [])].join("\n"), ...blocks].join("\n\n") + "\n";
}
