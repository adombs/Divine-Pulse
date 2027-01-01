/**
 * A build as text to post, and read back from a post: the labelled lines Export Team writes for planned builds
 * (plannedBuild.ts), so a build pasted from there, plain or Markdown, is read as well. Pure; tested by
 * scripts/test-build-text.mjs.
 */
import { EMPTY_PLAN, PLAN_MAX, type UnitPlan } from "./api.ts";
import type { Build } from "./builds.ts";
import type { ReferenceData, SkillKey } from "./reference/types";

type SkillLabels = Readonly<Record<SkillKey, string>>;
export const BUILD_NAME_MAX = 60;
const MAX_TEXT = 100_000;
const RANK = /^(E|D|C|B|A|S)(\+?)$/i;

export function buildAsText({ name, plan }: Pick<Build, "name" | "plan">, labels: SkillLabels): string {
  const lines: [string, string][] = [
    ["Class path", plan.classes.join(" → ")],
    ["Skills", (Object.keys(labels) as SkillKey[]).filter((k) => plan.skills[k]).map((k) => `${labels[k]} ${plan.skills[k]}`).join(", ")],
    ["Abilities", plan.abilities.join(", ")],
    ["Combat Arts", plan.arts.join(", ")],
    ["Equipment", plan.equipment.join(", ")],
    ["Battalion", plan.battalion],
  ];
  return [name, ...lines.filter(([, text]) => text).map(([label, text]) => `${label}: ${text}`)].join("\n") + "\n";
}

export interface ReadBuild {
  name: string;
  plan: UnitPlan;
  /** What the text names that the game doesn't have, or that a plan has no room for. */
  left: string[];
}

const FIELDS: Record<string, "classes" | "skills" | "abilities" | "arts" | "equipment" | "battalion" | "skip"> = {
  "class path": "classes", classes: "classes", class: "classes", skills: "skills", "skill ranks": "skills", abilities: "abilities",
  "combat arts": "arts", equipment: "equipment", battalion: "battalion", supports: "skip", notes: "skip",
};
const fold = (name: string) => name.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
/** A line without its Markdown: list and heading marks, bold, and backslashes before punctuation. */
const plain = (line: string) => line.replace(/^\s*(?:[-*]|#+)\s+/, "").replace(/\*\*/g, "").replace(/\\([^\w\s])/g, "$1").trim();

/**
 * Every build in the text. Names are spelled the way the game's are, whatever the capitals; where a kind isn't
 * imported, they are taken as written. `tidy` spells an ability the way plans do.
 */
export function readBuildText(text: string, data: ReferenceData | null, labels: SkillLabels, tidy: (name: string) => string): ReadBuild[] {
  const index = (names: string[]) => new Map(names.map((n) => [fold(n), n] as const));
  const known = {
    classes: index((data?.classes ?? []).map((c) => c.name)),
    abilities: index((data?.abilities ?? []).map((a) => a.name)),
    arts: index((data?.combat_arts ?? []).map((a) => a.name)),
    equipment: index([...(data?.items ?? []), ...(data?.magic ?? [])].map((i) => i.name)),
    battalion: index((data?.battalions ?? []).map((b) => b.name)),
  };
  const skillOf = new Map((Object.keys(labels) as SkillKey[]).map((k) => [fold(labels[k]), k] as const));
  const out: ReadBuild[] = [];
  let heading = "";
  let current: ReadBuild | null = null;
  let seen = new Set<string>();
  for (const raw of text.slice(0, MAX_TEXT).split(/\r?\n/)) {
    const line = plain(raw);
    if (!line) continue;
    const [, label = "", value = ""] = /^([^:]+):\s*(.*)$/.exec(line) ?? [];
    const field = Object.hasOwn(FIELDS, fold(label)) ? FIELDS[fold(label)] : undefined;
    if (!field) { heading = line; current = null; continue; }
    if (!current || seen.has(field)) {
      current = { name: heading.slice(0, BUILD_NAME_MAX).trim() || "Pasted build", plan: { ...EMPTY_PLAN, skills: {} }, left: [] };
      seen = new Set();
      out.push(current);
    }
    if (field === "skip") continue;
    seen.add(field);
    const { plan, left } = current;
    const items = value.replace(/✓/g, "").split(field === "classes" ? /→|->|>|,/ : field === "battalion" ? /\n/ : /,/).map((s) => s.trim()).filter(Boolean);
    if (field === "skills") {
      for (const item of items) {
        const [, skill = "", rank = ""] = /^(.*)\s+(\S+)$/.exec(item) ?? [];
        const key = skillOf.get(fold(skill));
        if (key && RANK.test(rank)) plan.skills[key] = rank.toUpperCase(); else left.push(item);
      }
      continue;
    }
    const names: string[] = [];
    for (const item of items) {
      const spelled = field === "abilities" ? tidy(item) : item;
      const name = known[field].size ? known[field].get(fold(spelled)) : spelled;
      if (!name) left.push(item); else if (!names.includes(name)) names.push(name);
    }
    if (field === "battalion") { plan.battalion = names[0] ?? ""; continue; }
    const max = field === "classes" ? names.length : PLAN_MAX[field];
    plan[field] = names.slice(0, max);
    left.push(...names.slice(max));
  }
  return out.filter(({ plan: p }) => p.classes.length || Object.keys(p.skills).length || p.abilities.length || p.arts.length || p.equipment.length || p.battalion);
}

/** The name, or with a number after it when it is taken. */
export function freeBuildName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let free = name;
  for (let n = 2; used.has(free.toLowerCase()); n += 1) free = `${name.slice(0, BUILD_NAME_MAX - ` ${n}`.length)} ${n}`;
  return free;
}
