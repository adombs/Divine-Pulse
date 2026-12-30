/**
 * A run's ruleset checked against its recorded battles: for each rule Divine Pulse can see in the data, the battles
 * that broke it. A rule is checked by the check it picked (`Rule.check`), else when its name is a suggested rule's
 * (matched like duplicates are: case and punctuation ignored); any other rule stays "not checked". The checks are conservative: they flag only what the
 * recording shows for sure, and say what they looked at. Nothing here touches the page, so it is tested on its own
 * (scripts/test-rule-check.mjs).
 */
import type { Battle, BattleUnit, Unit } from "./api.ts";
import { ruleCheckId, type Rule, type RuleCheckId } from "./ruleset.ts";
import { inLine, lineOf, type ClassFamily } from "./reference/classLines.ts";

/** How the page names a battle and what kind it is (battle/scenarios.ts `battleName`), passed in to keep this pure. */
export type DescribeBattle = (battle: Battle) => { title: string; kind: string | null };

/**
 * What the reference data and the run say, for the checks that need them (No flying classes, House only), passed in to
 * keep this pure. Without it, or without the part a check needs, that rule stays "not checked".
 */
export interface RuleLookup {
  /** A class's movement types by its name ("Flying"), or undefined for a class the reference doesn't know. */
  classTypes?: (className: string) => readonly string[] | undefined;
  /** A battle unit's affiliation ("Blue Lions"), or undefined for someone the reference or roster doesn't know. */
  houseOf?: (unit: { key: string; name: string }) => string | undefined;
  /** The house the run is played with, from its route, or null when the run doesn't say. */
  runHouse?: string | null;
}

export interface BrokenIn {
  id: string;
  title: string;
  /** What broke the rule there, in a few words ("2 Divine Pulses"). */
  why: string;
}

export type RuleCheck =
  | { state: "unchecked" }
  | { state: "kept"; looked: string }
  | { state: "broken"; looked: string; battles: BrokenIn[] };

/** Your army's units in a battle: guests (on your side without being in the army) don't count against a rule. */
const army = (b: Battle): BattleUnit[] => b.units.filter((u) => !u.guest);
/** Deployed on the map, not as an adjutant. */
const deployed = (b: Battle): BattleUnit[] => army(b).filter((u) => !u.adjutant_of);

const LORDS = new Set(["byleth", "edelgard", "dimitri", "claude"]);
/** Byleth (by name or the Professor's personal ability) or a house leader. */
export function isLord(u: Pick<Unit, "name" | "personal_ability">): boolean {
  const first = u.name.toLowerCase().split(/\s+/)[0] ?? "";
  return LORDS.has(first) || u.personal_ability.toLowerCase().replace(/ /g, "").startsWith("professor");
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUMBER = `(\\d{1,2}|${Object.keys(WORDS).join("|")})`;
/** Numbers that are the limit itself: "six units", "four-man", "deploy 5", "at most three" (not "1 adjutant", "Part 2"). */
const LIMITS = [
  new RegExp(`\\b${NUMBER}[\\s-]+(?:units?|characters?|people|man|men)\\b`),
  new RegExp(`\\bdeploy(?:ing)?\\s+(?:only\\s+|just\\s+)?${NUMBER}\\b`),
  new RegExp(`\\b(?:at most|up to|no more than|max(?:imum)?(?: of)?)\\s+${NUMBER}\\b`),
];
/** Low man's limit, a digit or one to twelve: the number the rule gives for its units, else the first in its name or
 * description, else six. */
export function lowManLimit(rule: Rule): number {
  const text = `${rule.name} ${rule.description}`.toLowerCase();
  for (const limit of LIMITS) {
    const found = text.match(limit)?.[1];
    if (found) return Math.max(1, WORDS[found] ?? Number(found));
  }
  const digit = text.match(/\b(\d{1,2})\b/);
  if (digit) return Math.max(1, Number(digit[1]));
  const word = text.match(new RegExp(`\\b(${Object.keys(WORDS).join("|")})\\b`));
  return word ? WORDS[word[1]] : 6;
}

interface Context {
  battles: Battle[];
  units: Unit[];
  describe: DescribeBattle;
  lookup: RuleLookup;
}

/** The DLC's extra auxiliary battles, by scenario; the DLC's other battles are Cindered Shadows' chapters (battle/scenarios.ts). */
const isExtraAuxiliary = (b: Battle) => b.scenario != null && b.scenario >= 81 && b.scenario <= 85;

/** What a check found, or null when it can't check this run (the data it needs isn't there). */
type Check = (rule: Rule, ctx: Context) => { looked: string; battles: BrokenIn[] } | null;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A check that looks at each battle on its own: `why` says what broke the rule there, or null. */
const perBattle = (looked: (n: number) => string, why: (b: Battle, ctx: Context, rule: Rule) => string | null): Check => (rule, ctx) => ({
  looked: looked(ctx.battles.length),
  battles: ctx.battles.flatMap((b) => {
    const reason = why(b, ctx, rule);
    return reason ? [{ id: b.id, title: ctx.describe(b).title, why: reason }] : [];
  }),
});

/** Deaths the run recorded in a battle it still has, by battle id. */
function deathsByBattle(ctx: Context): Map<string, Unit[]> {
  const ids = new Set(ctx.battles.map((b) => b.id));
  const out = new Map<string, Unit[]>();
  for (const u of ctx.units) {
    const id = u.death?.battle_id;
    if (id && ids.has(id)) out.set(id, [...(out.get(id) ?? []), u]);
  }
  return out;
}

const names = (units: { name: string }[]) => units.map((u) => u.name).join(", ");

/** The houses a player teaches or can recruit students from; faculty and knights belong to none of them. */
const STUDENT_HOUSES = new Set(["Black Eagles", "Blue Lions", "Golden Deer", "Ashen Wolves"]);
const LEADER_HOUSE: Record<string, string> = { edelgard: "Black Eagles", dimitri: "Blue Lions", claude: "Golden Deer" };

/** The run's house: its route's, else the house of the first house leader deployed in its battles. */
function runHouse(ctx: Context): string | null {
  if (ctx.lookup.runHouse) return ctx.lookup.runHouse;
  for (const b of ctx.battles) {
    for (const u of deployed(b)) {
      const house = LEADER_HOUSE[u.name.toLowerCase().split(/\s+/)[0] ?? ""];
      if (house) return house;
    }
  }
  return null;
}

const CHECKS: Record<Exclude<RuleCheckId, "none">, Check> = {
  "divine-pulse": perBattle(
    (n) => `Divine Pulse uses in ${count(n, "battle")}`,
    (b) => {
      const used = Math.max(b.divine_pulses ?? 0, b.events.filter((e) => e.kind === "divine_pulse").length);
      return used > 0 ? count(used, "Divine Pulse") : null;
    },
  ),
  "auxiliary": perBattle(
    (n) => `the kind of ${count(n, "battle")}`,
    (b, ctx) => {
      const kind = ctx.describe(b).kind;
      return kind === "auxiliary" ? "an auxiliary battle" : kind === "quest" ? "a quest battle" : kind === "dlc" && isExtraAuxiliary(b) ? "a DLC auxiliary battle" : null;
    },
  ),
  "battalions": perBattle(
    (n) => `battalions recorded in ${count(n, "battle")}`,
    (b) => {
      const with_ = deployed(b).filter((u) => typeof u.battalion === "string" && u.battalion.trim());
      return with_.length ? `${names(with_)} led a battalion` : null;
    },
  ),
  "low-man": perBattle(
    (n) => `units deployed in ${count(n, "battle")}`,
    (b, _ctx, rule) => {
      const limit = lowManLimit(rule);
      const n = deployed(b).length;
      return n > limit ? `${n} units deployed (at most ${limit})` : null;
    },
  ),
  "byleth-solo": (_rule, ctx) => {
    // Judged by the roster unit where there is one, so a renamed Byleth is still the Professor. The house leaders are
    // left aside: the game makes them deploy in story battles, and the rule allows what the game forces.
    const roster = new Map(ctx.units.map((u) => [u.key, u] as const));
    const lord = (u: BattleUnit) => isLord(roster.get(u.key) ?? { name: u.name, personal_ability: "" });
    return {
      looked: `units deployed in ${count(ctx.battles.length, "battle")} (house leaders aside, as the game deploys them)`,
      battles: ctx.battles.flatMap((b) => {
        const others = deployed(b).filter((u) => !lord(u));
        return others.length ? [{ id: b.id, title: ctx.describe(b).title, why: `${names(others)} deployed` }] : [];
      }),
    };
  },
  "flying": (_rule, ctx) => {
    const types = ctx.lookup.classTypes;
    if (!types) return null;
    return {
      looked: `the classes of deployed units in ${count(ctx.battles.length, "battle")}`,
      battles: ctx.battles.flatMap((b) => {
        const fliers = deployed(b).filter((u) => types(u.class_name)?.includes("Flying"));
        if (!fliers.length) return [];
        return [{ id: b.id, title: ctx.describe(b).title, why: fliers.map((u) => `${u.name} as ${u.class_name}`).join(", ") }];
      }),
    };
  },
  "house-only": (_rule, ctx) => {
    const houseOf = ctx.lookup.houseOf;
    const own = runHouse(ctx);
    if (!houseOf || !own) return null;
    return {
      looked: `the houses of deployed units in ${count(ctx.battles.length, "battle")} (students only, not faculty or knights)`,
      battles: ctx.battles.flatMap((b) => {
        const others = deployed(b).filter((u) => {
          const house = houseOf(u);
          return house !== undefined && STUDENT_HOUSES.has(house) && house !== own;
        });
        return others.length ? [{ id: b.id, title: ctx.describe(b).title, why: `${names(others)} from another house` }] : [];
      }),
    };
  },
  "reclassing": (_rule, ctx) => {
    // Each unit's line is the weapon family of the first trained class it was deployed in (reference/classLines.ts);
    // a battle breaks the rule when a deployed unit is in a class outside it. Classes in no line (Commoner, Noble, the
    // lords' and other classes the game gives) never count.
    const lines = new Map<string, { families: readonly ClassFamily[]; from: string }>();
    return {
      looked: `the classes of deployed units in ${count(ctx.battles.length, "battle")}, against the first trained class each had (lords' and other classes the game gives aside)`,
      battles: ctx.battles.flatMap((b) => {
        const out: string[] = [];
        for (const u of deployed(b)) {
          const line = lines.get(u.key);
          if (!line) {
            const families = lineOf(u.class_name);
            if (families) lines.set(u.key, { families, from: u.class_name });
          } else if (!inLine(line.families, u.class_name)) {
            out.push(`${u.name} as ${u.class_name} (started as ${line.from})`);
          }
        }
        return out.length ? [{ id: b.id, title: ctx.describe(b).title, why: out.join(", ") }] : [];
      }),
    };
  },
  "lord-fall": (_rule, ctx) => {
    const deaths = deathsByBattle(ctx);
    return {
      looked: `deaths of Byleth and the house leaders in ${count(ctx.battles.length, "battle")}`,
      battles: ctx.battles.flatMap((b) => {
        const lords = (deaths.get(b.id) ?? []).filter(isLord);
        return lords.length ? [{ id: b.id, title: ctx.describe(b).title, why: `${names(lords)} fell` }] : [];
      }),
    };
  },
  "nuzlocke": (_rule, ctx) => {
    // Only the death part: a unit that fell must not fight again. Recruits a month can't be told from the recording.
    const at = new Map(ctx.battles.map((b) => [b.id, Date.parse(b.started_at)]));
    const fell = new Map<string, number>();
    for (const u of ctx.units) {
      const t = u.death?.battle_id ? at.get(u.death.battle_id) : undefined;
      if (t !== undefined) fell.set(u.key, t);
    }
    return {
      looked: `fallen units fighting again, in ${count(ctx.battles.length, "battle")} (not recruits a month)`,
      battles: ctx.battles.flatMap((b) => {
        const start = Date.parse(b.started_at);
        const again = army(b).filter((u) => (fell.get(u.key) ?? Infinity) < start);
        return again.length ? [{ id: b.id, title: ctx.describe(b).title, why: `${names(again)} fought after falling` }] : [];
      }),
    };
  },
};

/** Whether Divine Pulse checks this rule: it picked a check, or its name is a suggested rule's. */
export const canCheck = (rule: Pick<Rule, "name" | "check">): boolean => ruleCheckId(rule) !== "none";

/** Each rule checked against the run's battles (in the order given) and its roster (for deaths). */
export function checkRules(rules: readonly Rule[], battles: readonly Battle[], units: readonly Unit[], describe: DescribeBattle, lookup: RuleLookup = {}): RuleCheck[] {
  // Without a battle there is nothing to have kept a rule in.
  if (!battles.length) return rules.map(() => ({ state: "unchecked" }));
  const ctx: Context = { battles: [...battles].sort((a, b) => a.started_at.localeCompare(b.started_at)), units: [...units], describe, lookup };
  return rules.map((rule) => {
    const id = ruleCheckId(rule);
    const found = id === "none" ? null : CHECKS[id](rule, ctx);
    if (!found) return { state: "unchecked" };
    const { looked, battles: broken } = found;
    return broken.length ? { state: "broken", looked, battles: broken } : { state: "kept", looked };
  });
}

/** The ruleset's verdict in a few words: "3 checked rules kept", "2 rules broken", or "" with nothing checked. */
export function checkSummary(checks: readonly RuleCheck[]): string {
  const broken = checks.filter((c) => c.state === "broken").length;
  const checked = checks.filter((c) => c.state !== "unchecked").length;
  if (broken) return `${count(broken, "rule")} broken`;
  if (!checked) return "";
  return `${count(checked, "checked rule")} kept`;
}

/** A rule a battle broke, and what broke it there. */
export interface BrokeRule {
  rule: string;
  why: string;
}

/** The rules each battle broke, by battle id, in the ruleset's order (for History's cards). */
export function brokenByBattle(rules: readonly Rule[], checks: readonly RuleCheck[]): Map<string, BrokeRule[]> {
  const out = new Map<string, BrokeRule[]>();
  checks.forEach((check, i) => {
    if (check.state !== "broken" || !rules[i]) return;
    for (const b of check.battles) out.set(b.id, [...(out.get(b.id) ?? []), { rule: rules[i].name, why: b.why }]);
  });
  return out;
}

/** A battle's broken rules in a few words, for its mark: Broke “No Divine Pulse”, or "Broke 2 rules". */
export function brokeLabel(broke: readonly BrokeRule[]): string {
  return broke.length === 1 ? `Broke “${broke[0].rule}”` : `Broke ${broke.length} rules`;
}

/** Each broken rule and what broke it, for the mark's tooltip: "Broke Low man: 8 units deployed (at most 6)". */
export function brokeDetail(broke: readonly BrokeRule[]): string {
  return broke.map((r) => `Broke ${r.rule}: ${r.why}`).join("; ");
}

/**
 * The run's battles with `battle` as it is now: in place of its stored copy, or added when it isn't stored yet (a
 * battle in progress), so the Battle page judges the battle it shows.
 */
export function withBattle(battles: readonly Battle[], battle: Battle): Battle[] {
  return battles.some((b) => b.id === battle.id) ? battles.map((b) => (b.id === battle.id ? battle : b)) : [...battles, battle];
}
