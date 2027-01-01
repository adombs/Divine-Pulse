/**
 * What a run's recap says (RecapPicture.tsx): the whole run on one card, worked out from its finished battles, its
 * roster and its checked rules. Pure; tested by scripts/test-run-progress.mjs.
 */
import type { Battle, Unit } from "../../api";
import { wasCleared } from "../../battleCleared";
import { fallenList } from "../../fallen";
import { clock, plural } from "../../format";
import { ROUTES } from "../../reference/supportRules";
import type { RuleCheck } from "../../ruleCheck";
import { armySprite } from "./map";
import type { Sprite } from "./mapIcons";
import { pictureDate, shorten } from "./resultPicture";
import { buildRunLedger } from "./runStatsLedger";
import { battleName, isChapter, missionChapter, progressText, routeOf, runProgress } from "./scenarios";
import { leader } from "./stats";

/** The card's size in CSS pixels, and so the PNG's: a battle's picture's. */
export { PICTURE_H as RECAP_H, PICTURE_W as RECAP_W } from "./resultPicture";

/** What fits: units of the team, the run's rules (two lines), and names of the lost before "and N more". */
export const MAX_TEAM = 12;
export const MAX_RULES = 5;
export const MAX_LOST = 5;
const MAX_NAME = 22;
const MAX_TITLE = 60;

export interface RecapUnit {
  key: string;
  name: string;
  className: string;
  level: number;
  sprite: Sprite;
  /** Lost for good, in that battle or since. */
  lost: boolean;
}

export interface RecapRule {
  name: string;
  /** null: a rule Divine Pulse can't check. */
  kept: boolean | null;
}

export interface RecapFacts {
  name: string;
  /** "Verdant Wind", or the house while the route isn't settled; "" when neither is known. */
  route: string;
  tags: string[];
  /** "Chapter 7 of 22", "All 22 chapters"; "" before the first chapter. */
  progress: string;
  /** How far through the story, 0 to 1; null while its length isn't known. */
  share: number | null;
  /** The route's last chapter is won. */
  done: boolean;
  dates: string;
  stats: { label: string; value: string }[];
  mvp: { name: string; note: string } | null;
  /** The battle that cost the most falls and Divine Pulses, or the longest when none cost any. */
  hardest: { label: string; title: string; note: string } | null;
  lost: string;
  team: { title: string; units: RecapUnit[]; more: number };
  rules: { list: RecapRule[]; more: number };
}

export interface RecapInput {
  name?: string | null;
  route?: string | null;
  tags?: readonly string[];
  /** The run's battles as statistics count them, any order; one still on is left out. */
  battles: readonly Battle[];
  units: readonly Unit[];
  rules?: readonly { name: string }[];
  checks?: readonly RuleCheck[] | null;
}

const HOUSES: Record<string, string> = { "black-eagles": "Black Eagles", "blue-lions": "Blue Lions", "golden-deer": "Golden Deer" };

/** The finished battles, newest first. */
const finished = (battles: readonly Battle[]) => battles.filter((b) => b.ended_at && !b.active).sort((a, b) => b.started_at.localeCompare(a.started_at));

/** The furthest chapter the run has won, and the route it was won on. */
function story(done: readonly Battle[], route: string | null | undefined) {
  const last = done.find((b) => isChapter(b) && wasCleared(b));
  if (!last) return null;
  // A house (or no route yet) says less than the battle itself once Part II has begun.
  const on = ROUTES.some((r) => r.id === route) ? route : routeOf(last) ?? route;
  const progress = missionChapter(last.scenario!, on) === undefined ? null : runProgress({ scenario: last.scenario! }, on);
  return { route: on, progress };
}

/** Whether the run has won its route's last chapter: the Chronicle offers the recap then. */
export const storyWon = (battles: readonly Battle[], route?: string | null): boolean => !!story(finished(battles), route)?.progress?.done;

/** The lost in a line: names up to MAX_LOST, the rest counted. */
function lostText(names: string[]): string {
  if (!names.length) return "No one";
  const shown = names.slice(0, names.length > MAX_LOST ? MAX_LOST - 1 : MAX_LOST).map((n) => shorten(n, MAX_NAME));
  const parts = names.length > shown.length ? [...shown, `${names.length - shown.length} more`] : shown;
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export function runRecap({ name, route, tags = [], battles, units, rules = [], checks }: RecapInput): RecapFacts {
  const done = finished(battles);
  const { characters, run, rows, sums } = buildRunLedger(done, "characters");
  const at = story(done, route);
  const progress = at?.progress ?? null;
  const on = at?.route ?? route;
  const lost = fallenList(units, done, battleName);

  const stats: RecapFacts["stats"] = [{ label: run.battles === 1 ? "Battle" : "Battles", value: String(run.battles) }];
  if (run.turns !== null) stats.push({ label: "Turns", value: String(run.turns) });
  stats.push({ label: "In battle", value: clock(run.seconds) });
  if (run.defeats !== null) stats.push({ label: "Kills", value: String(run.defeats) });
  if (sums.dealt.value !== null) stats.push({ label: "Damage dealt", value: sums.dealt.value.toLocaleString() });
  stats.push({ label: run.divine_pulses === 1 ? "Divine Pulse" : "Divine Pulses", value: String(run.divine_pulses) });

  const best = leader(characters, (c) => c.mvp);
  const lostIn = (b: Battle) => lost.filter((f) => f.battle?.id === b.id).length;
  const cost = (b: Battle) => lostIn(b) + b.divine_pulses;
  const hardest = [...done].sort((a, b) => cost(b) - cost(a) || (b.turn ?? 0) - (a.turn ?? 0) || b.seconds - a.seconds)[0];

  // The team as it last fought a chapter: a side battle after it is often fought by whoever needs the experience.
  const last = done.find(isChapter) ?? done[0];
  const score = new Map(rows.map((r) => [r.id, r.values.combat[0] ?? 0]));
  const gone = new Set(lost.map((f) => f.unit.key));
  const team = (last?.units ?? []).filter((u) => !u.guest && !u.adjutant_of).sort((a, b) => (score.get(b.key) ?? 0) - (score.get(a.key) ?? 0) || a.name.localeCompare(b.name));

  // Rules with a verdict first: when not all fit, those say the most.
  const judged = rules.map((r, i): RecapRule => {
    const state = checks?.[i]?.state ?? "unchecked";
    return { name: shorten(r.name, 26), kept: state === "unchecked" ? null : state === "kept" };
  }).sort((a, b) => Number(a.kept === null) - Number(b.kept === null));

  const first = done.length ? pictureDate(done[done.length - 1].started_at) : "";
  const latest = done.length ? pictureDate(done[0].started_at) : "";
  return {
    name: shorten(name ?? "", MAX_TITLE) || "Run",
    route: ROUTES.find((r) => r.id === on)?.name ?? HOUSES[on ?? ""] ?? "",
    tags: [...tags],
    progress: progress ? progressText(progress) : "",
    share: progress?.routeKnown ? Math.min(1, progress.chapter / progress.of) : null,
    done: !!progress?.done,
    dates: first === latest ? first : `${first} – ${latest}`,
    stats,
    mvp: best && { name: shorten(best.name, MAX_NAME), note: [`MVP of ${plural(best.mvp, "battle")}`, best.defeats !== null && plural(best.defeats, "kill")].filter(Boolean).join(" · ") },
    hardest: hardest ? {
      label: cost(hardest) ? "Hardest battle" : "Longest battle",
      title: shorten(battleName(hardest).title, MAX_TITLE),
      note: [
        lostIn(hardest) > 0 && `${lostIn(hardest)} lost`,
        hardest.divine_pulses > 0 && plural(hardest.divine_pulses, "Divine Pulse"),
        hardest.turn !== null && plural(hardest.turn, "turn"),
        clock(hardest.seconds),
      ].filter(Boolean).join(" · "),
    } : null,
    lost: lostText(lost.map((f) => f.unit.name)),
    team: {
      title: progress?.done ? "Final team" : "The team",
      units: team.slice(0, MAX_TEAM).map((u) => ({ key: u.key, name: shorten(u.name, MAX_NAME), className: u.class_name, level: u.level, sprite: armySprite(u), lost: gone.has(u.key) })),
      more: Math.max(0, team.length - MAX_TEAM),
    },
    rules: {
      list: judged.slice(0, MAX_RULES),
      more: Math.max(0, rules.length - MAX_RULES),
    },
  };
}

export const recapFilename = (run?: string | null) => `${run?.trim() || "Run"} recap.png`;

/** For the card's screen-reader text. */
export function recapSummary(f: RecapFacts): string {
  return [
    [f.name, f.route, ...f.tags].filter(Boolean).join(", "),
    f.progress,
    f.stats.map((s) => `${s.label} ${s.value}`).join(", "),
    f.mvp && `MVP ${f.mvp.name}`,
    f.hardest && `${f.hardest.label}: ${f.hardest.title}, ${f.hardest.note}`,
    `Lost for good: ${f.lost}`,
    f.team.units.length && `${f.team.title}: ${f.team.units.map((u) => `${u.name}, ${u.className} level ${u.level}`).join("; ")}`,
    f.rules.list.length && `Rules: ${f.rules.list.map((r) => `${r.name}${r.kept === null ? "" : r.kept ? " kept" : " broken"}`).join("; ")}`,
  ].filter(Boolean).join(". ");
}
