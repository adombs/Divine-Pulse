/**
 * A run's ruleset: the self-imposed rules the player plays it under (Classic, No Divine Pulse, a rule of their own).
 * The limits mirror the backend's (backend/app/domain/runs.py); the backend checks everything again. Here are the
 * one-click suggestions, the edits the Runs page makes (add, change, remove, move), and the arithmetic of the ruleset's
 * picture (its columns, and how long it stays in a video). Nothing here touches the page, so it is tested on its own
 * (scripts/test-ruleset.mjs).
 */

export interface Rule {
  name: string;
  /** What the rule means ("" when the name says it all). */
  description: string;
  /**
   * Which check judges the rule against the run's recorded battles (ruleCheck.ts), or "none" for never. Without one, as
   * in rules saved before checks had ids, a rule is checked when its name is a suggested rule's.
   */
  check?: RuleCheckId;
}

/**
 * The checks a rule can pick, each named after the suggested rule it comes from, in the order the editor lists them.
 * The backend keeps the same ids (backend/app/domain/runs.py `RuleCheckId`).
 */
export const RULE_CHECKS = [
  { id: "divine-pulse", rule: "No Divine Pulse" },
  { id: "auxiliary", rule: "No auxiliary battles" },
  { id: "battalions", rule: "No battalions" },
  { id: "low-man", rule: "Low man" },
  { id: "byleth-solo", rule: "Byleth solo" },
  { id: "flying", rule: "No flying classes" },
  { id: "reclassing", rule: "No reclassing" },
  { id: "house-only", rule: "House only" },
  { id: "lord-fall", rule: "Lord can't fall" },
  { id: "nuzlocke", rule: "Nuzlocke" },
] as const;

export type RuleCheckId = (typeof RULE_CHECKS)[number]["id"] | "none";

const CHECK_IDS = new Set<string>([...RULE_CHECKS.map((c) => c.id), "none"]);
/** A check id as saved or received, or undefined for anything Divine Pulse doesn't know. */
export const readCheckId = (value: unknown): RuleCheckId | undefined =>
  typeof value === "string" && CHECK_IDS.has(value) ? (value as RuleCheckId) : undefined;

export const MAX_RULES = 40;
export const RULE_NAME_LEN = 60;
export const RULE_DESCRIPTION_LEN = 280;

/** Control characters dropped and whitespace collapsed, like the server does (validation.ts `cleanText`). */
export function cleanRuleText(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
}

/** A name matched the way duplicates are found: cleaned, and case and punctuation ignored, in any alphabet (a name with
 * no letters or numbers is matched as it is). */
export const ruleKey = (name: string) => {
  const plain = cleanRuleText(name).normalize("NFC").toLowerCase();
  return plain.replace(/[^\p{L}\p{M}\p{N}]+/gu, "") || plain;
};
const key = ruleKey;

const CHECK_BY_NAME = new Map<string, RuleCheckId>(RULE_CHECKS.map((c) => [ruleKey(c.rule), c.id]));
/**
 * The check that judges a rule: the one it picked, else the one of the suggested rule its name matches (case and
 * punctuation ignored), else "none".
 */
export const ruleCheckId = (rule: Pick<Rule, "name" | "check">): RuleCheckId => rule.check ?? CHECK_BY_NAME.get(ruleKey(rule.name)) ?? "none";

/** Why a rule can't be saved as it is, or null. `others`: the run's other rules (a name can't be there twice). */
export function ruleError(rule: Rule, others: readonly Rule[]): string | null {
  const name = cleanRuleText(rule.name);
  if (!name) return "A rule needs a name.";
  if (name.length > RULE_NAME_LEN) return `A rule's name must be at most ${RULE_NAME_LEN} characters.`;
  if (cleanRuleText(rule.description).length > RULE_DESCRIPTION_LEN) return `A description must be at most ${RULE_DESCRIPTION_LEN} characters.`;
  if (others.some((r) => key(r.name) === key(name))) return "This run already has that rule.";
  return null;
}

export function cleanRule(rule: Rule): Rule {
  const out: Rule = { name: cleanRuleText(rule.name), description: cleanRuleText(rule.description) };
  const check = readCheckId(rule.check);
  if (check) out.check = check;
  return out;
}

/** Whether two rules are saved the same (name, description and check), after cleaning. */
export function sameRule(a: Rule, b: Rule): boolean {
  const x = cleanRule(a);
  const y = cleanRule(b);
  return x.name === y.name && x.description === y.description && x.check === y.check;
}

/** Whether the ruleset has a rule of this name. */
export const hasRule = (rules: readonly Rule[], name: string): boolean => rules.some((r) => key(r.name) === key(name));

/** The rules with `rule` added at the end (unchanged if it can't be: a duplicate, a bad rule, or no room). */
export function addRule(rules: readonly Rule[], rule: Rule): Rule[] {
  if (rules.length >= MAX_RULES || ruleError(rule, rules)) return [...rules];
  return [...rules, cleanRule(rule)];
}

/** The rules with the one at `index` replaced (unchanged if the new one can't be saved). */
export function updateRule(rules: readonly Rule[], index: number, rule: Rule): Rule[] {
  if (index < 0 || index >= rules.length || ruleError(rule, rules.filter((_, i) => i !== index))) return [...rules];
  return rules.map((r, i) => (i === index ? cleanRule(rule) : r));
}

export const removeRule = (rules: readonly Rule[], index: number): Rule[] => rules.filter((_, i) => i !== index);

/**
 * The rules with a removed `rule` put back at `index` (clamped into the list), for Undo. Unchanged if it can't be: the
 * ruleset is full, or has a rule of that name again.
 */
export function restoreRule(rules: readonly Rule[], index: number, rule: Rule): Rule[] {
  if (rules.length >= MAX_RULES || ruleError(rule, rules)) return [...rules];
  const out = [...rules];
  out.splice(Math.max(0, Math.min(out.length, index)), 0, cleanRule(rule));
  return out;
}

/**
 * The rules with an edit undone, for Undo: the rule saved as `edited` (found wherever it is now) gets back `original`.
 * Unchanged if it can't be: the edited rule was removed or changed since, or another rule now has the old name.
 */
export function revertRuleEdit(rules: readonly Rule[], edited: Rule, original: Rule): Rule[] {
  const index = rules.findIndex((r) => sameRule(r, edited));
  if (index < 0) return [...rules];
  return updateRule(rules, index, original);
}

/** The rules with the one at `from` moved to `to` (both clamped into the list). */
export function moveRule(rules: readonly Rule[], from: number, to: number): Rule[] {
  const out = [...rules];
  if (from < 0 || from >= out.length) return out;
  const [moved] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, moved);
  return out;
}

/** A saved or received ruleset made safe to use: rules with a name, cleaned, no duplicates, at most MAX_RULES. */
export function sanitizeRules(saved: unknown): Rule[] {
  if (!Array.isArray(saved)) return [];
  let out: Rule[] = [];
  for (const item of saved) {
    if (!item || typeof item !== "object") continue;
    const { name, description, check } = item as Record<string, unknown>;
    if (typeof name !== "string") continue;
    const rule: Rule = { name, description: typeof description === "string" ? description : "" };
    const id = readCheckId(check);
    if (id) rule.check = id;
    out = addRule(out, rule);
  }
  return out;
}

/** A group of suggestions, as the Runs page shows them. */
export interface SuggestionGroup {
  title: string;
  rules: Rule[];
}

/**
 * The challenge rules Three Houses players set themselves most often (from r/fireemblem, Serenes Forest and GameFAQs
 * challenge-run threads), one click each. The names are what people call them; the descriptions say what they mean.
 */
export const RULE_SUGGESTIONS: SuggestionGroup[] = [
  {
    title: "Difficulty",
    rules: [
      { name: "Maddening", description: "Play on Maddening difficulty." },
      { name: "Classic mode", description: "Fallen units are gone for good." },
      { name: "No New Game+", description: "Start fresh: no renown spent on carried-over supports, skills or levels." },
    ],
  },
  {
    title: "Ironman",
    rules: [
      { name: "No Divine Pulse", description: "Never turn back time; every mistake stands.", check: "divine-pulse" },
      { name: "No resets", description: "No reloading a save or restarting a chapter; whatever happens stays." },
      { name: "Nuzlocke", description: "A unit that falls is never used again, and at most one new recruit a month.", check: "nuzlocke" },
    ],
  },
  {
    title: "Resources",
    rules: [
      { name: "No DLC", description: "No Cindered Shadows, DLC classes, items, battalions or the Abyss shop." },
      { name: "No auxiliary battles", description: "Fight only the story chapters and paralogues: no grinding.", check: "auxiliary" },
      { name: "No bought stat boosters", description: "Seeds, Dew and other stat boosters only from chests and drops." },
      { name: "No forging", description: "No upgrading or repairing weapons at the blacksmith." },
      { name: "No battalions", description: "No battalions, so no gambits.", check: "battalions" },
    ],
  },
  {
    title: "Units",
    rules: [
      { name: "House only", description: "No recruiting students or faculty from other houses.", check: "house-only" },
      { name: "Byleth solo", description: "Only Byleth deploys, unless the game makes others.", check: "byleth-solo" },
      { name: "Low man", description: "Deploy at most six units in any battle.", check: "low-man" },
      { name: "Lord can't fall", description: "If Byleth or the house leader falls, the run is over.", check: "lord-fall" },
    ],
  },
  {
    title: "Classes",
    rules: [
      { name: "Randomized classes", description: "Roll each unit's next class at every certification; it sticks until the next." },
      { name: "No reclassing", description: "Every unit stays in its starting class line.", check: "reclassing" },
      { name: "No flying classes", description: "No Pegasus Knights, Wyvern Riders or other fliers.", check: "flying" },
    ],
  },
];

/** Suggestions in the order they are listed. */
export const ALL_SUGGESTIONS: Rule[] = RULE_SUGGESTIONS.flatMap((g) => g.rules);

/**
 * How many columns the ruleset's picture lays its rules out in: one while they fit in one, more for long rulesets,
 * fewer in a frame taller than wide.
 */
export function rulesetColumns(count: number, portrait: boolean): number {
  if (portrait) return count > 10 ? 2 : 1;
  if (count > 16) return 3;
  return count > 6 ? 2 : 1;
}

/** How long the ruleset page stays in a video (ms): long enough to read, longer the more rules there are. */
export const RULES_PAGE_MIN_MS = 2500;
export const RULES_PAGE_MAX_MS = 8000;
export const rulesetPageMs = (count: number): number => Math.min(RULES_PAGE_MAX_MS, RULES_PAGE_MIN_MS + Math.max(0, count) * 400);

/** How much smaller content `natural` px tall is drawn to fit `room` px (never bigger: 1 when it fits). */
export const fitScale = (natural: number, room: number): number => (natural > room && natural > 0 && room > 0 ? room / natural : 1);

/** What a ruleset file says it is (Runs → Export → Rulesets), like the run and battle exports' `format`. */
export const RULESET_FORMAT = "divine-pulse-ruleset";

/** A run's ruleset as the file it is exported to. */
export const rulesetFile = (runName: string, rules: readonly Rule[]) => ({ format: RULESET_FORMAT, version: 1, run: runName, rules: rules.map(cleanRule) });

/**
 * The rules in a file being imported: a ruleset file, a run's export (its ruleset), or a bare list of rules. Throws,
 * saying why, when there are none to import.
 */
export function readRulesetFile(payload: unknown): Rule[] {
  let list: unknown = payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const data = payload as Record<string, unknown>;
    if (data.format === "divine-pulse-battles") throw new Error("This is a battles file, not a ruleset.");
    const run = data.run && typeof data.run === "object" ? (data.run as Record<string, unknown>) : null;
    list = data.rules ?? run?.ruleset;
    if (list === undefined) throw new Error("This file has no ruleset.");
  }
  if (!Array.isArray(list)) throw new Error("This file has no ruleset.");
  const rules = sanitizeRules(list);
  if (!rules.length) throw new Error("This file's ruleset has no rules.");
  return rules;
}

/** `incoming` added after `rules`, skipping the ones already there, up to MAX_RULES. */
export const mergeRules = (rules: readonly Rule[], incoming: readonly Rule[]): Rule[] => incoming.reduce<Rule[]>((out, rule) => addRule(out, rule), [...rules]);
