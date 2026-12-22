/**
 * Each battalion a run used, battle by battle: who led it, its level and experience, the endurance and gambits it had
 * left when the battle was last read, and when it came back with more endurance than it left with (replenished at the
 * monastery). Battles recorded before battalions were read are skipped, not counted as "no battalion". Pure, so it is
 * tested on its own (scripts/test-battalion-history.mjs); History's Battalions section shows it.
 */
import type { Battle } from "../../api";
import { battalionLevel } from "../../reference/battalions";

export interface BattalionPoint {
  battle: Battle;
  leader: string;
  /** Experience as the game keeps it (one running total), and the level it makes; null when not read. */
  exp: number | null;
  level: number | null;
  endurance: number | null;
  gambitsLeft: number | null;
  /** It began this battle with more endurance than it ended the last one that read it with. */
  replenished: boolean;
}

export interface BattalionRun {
  key: string;
  name: string;
  id: number | null;
  /** Oldest first. */
  points: BattalionPoint[];
  /** Everyone who led it, in the order they first did. */
  leaders: string[];
  /** Their roster keys, in the same order. */
  leaderKeys: string[];
  /** As of the last battle that read it. */
  level: number | null;
  /** Experience into that level (0 at the top level). */
  levelExp: number | null;
  endurance: number | null;
  /** "max" at the top level, "close" within a quarter of it. */
  cap: "max" | "close" | null;
}

/** The endurance a battalion began a battle with, from the roster kept at its start: null when that roster wasn't kept,
 * didn't read it, or has the leader with another battalion. */
function enduranceAtStart(b: Battle, leader: string, id: number | null, name: string): number | null {
  const unit = Object.values(b.roster_snapshot ?? {}).find((u) => u.key === leader);
  if (!unit) return null;
  const same = id !== null && typeof unit.battalion_id === "number" ? unit.battalion_id === id : unit.battalion === name;
  return same ? unit.battalion_endurance ?? null : null;
}

/** Every battalion led in the run's finished battles, most battles first. */
export function battalionHistory(battles: readonly Battle[]): BattalionRun[] {
  const done = battles.filter((b) => b.ended_at && !b.active).sort((a, b) => a.started_at.localeCompare(b.started_at));
  const runs = new Map<string, BattalionRun>();
  for (const b of done) {
    for (const u of b.units) {
      if (u.guest || typeof u.battalion !== "string" || !u.battalion.trim()) continue;
      const id = typeof u.battalion_id === "number" ? u.battalion_id : null;
      const key = id !== null ? `id:${id}` : `name:${u.battalion}`;
      let run = runs.get(key);
      if (!run) {
        run = { key, name: u.battalion, id, points: [], leaders: [], leaderKeys: [], level: null, levelExp: null, endurance: null, cap: null };
        runs.set(key, run);
      }
      if (run.points.some((p) => p.battle.id === b.id)) continue;
      const before = [...run.points].reverse().find((p) => p.endurance !== null)?.endurance ?? null;
      const endurance = u.battalion_endurance ?? null;
      const began = enduranceAtStart(b, u.key, id, u.battalion);
      const most = Math.max(began ?? -1, endurance ?? -1);
      const lv = battalionLevel(u.battalion_exp);
      run.points.push({
        battle: b,
        leader: u.name,
        exp: u.battalion_exp ?? null,
        level: lv?.level ?? null,
        endurance,
        gambitsLeft: u.gambit_uses ?? null,
        replenished: before !== null && most > before,
      });
      if (!run.leaderKeys.includes(u.key)) { run.leaderKeys.push(u.key); run.leaders.push(u.name); }
    }
  }
  for (const run of runs.values()) {
    const read = [...run.points].reverse().find((p) => p.level !== null);
    const lv = read ? battalionLevel(read.exp) : null;
    run.level = lv?.level ?? null;
    run.levelExp = lv?.exp ?? null;
    run.endurance = [...run.points].reverse().find((p) => p.endurance !== null)?.endurance ?? null;
    run.cap = lv ? (lv.level >= 5 ? "max" : lv.level === 4 && lv.exp >= 75 ? "close" : null) : null;
  }
  return [...runs.values()].sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
}

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** A battalion's endurance chart in a sentence, for screen readers: "Endurance over 4 battles: 20 to 5 of 30, lowest 3,
 * replenished twice." The lowest is named only when it is below where it ends. */
export function enduranceSummary(run: BattalionRun, full: number | undefined): string {
  const battles = run.points.length === 1 ? "1 battle" : `${run.points.length} battles`;
  const read = run.points.filter((p) => p.endurance !== null).map((p) => p.endurance as number);
  if (!read.length) return `Endurance over ${battles}: not read.`;
  const first = read[0];
  const last = read[read.length - 1];
  const low = Math.min(...read);
  const of = full ? ` of ${full}` : "";
  const span = read.length === 1 ? `${last}${of}` : `${first} to ${last}${of}`;
  const replenished = run.points.filter((p) => p.replenished).length;
  return `Endurance over ${battles}: ${span}${low < last ? `, lowest ${low}` : ""}${replenished ? `, replenished ${times(replenished)}` : ""}.`;
}

/** Whether a battalion's endurance is at or under `percent` of its full endurance (false when either is unknown). */
export const lowEndurance = (run: Pick<BattalionRun, "endurance">, full: number | undefined, percent = 30): boolean =>
  run.endurance !== null && !!full && (100 * run.endurance) / full <= percent;

/** The element History's Battalions section sits in, for links to it. */
export const BATTALIONS_SECTION_ID = "history-battalions";

/**
 * Scroll History's Battalions section into view once the page shows it (it waits for the run's battles, up to 5 s),
 * and again as the sections above it finish loading and push it down.
 */
export function showBattalionsSection(tries = 50): void {
  const find = () => (typeof document === "undefined" ? null : document.getElementById(BATTALIONS_SECTION_ID));
  const el = find();
  if (!el) {
    if (tries > 0) setTimeout(() => showBattalionsSection(tries - 1), 100);
    return;
  }
  el.scrollIntoView({ block: "start" });
  for (const ms of [400, 1200]) setTimeout(() => find()?.scrollIntoView({ block: "start" }), ms);
}
