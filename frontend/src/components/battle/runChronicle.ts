/**
 * A run's chronicle: its finished battles in the order they were fought, and between them what happened to the army.
 * Who was there at the start, who joined, class changes and masteries (seen at the next battle that records them,
 * since the monastery isn't recorded), who fell and to whom, and the first unit to reach each tenth level. Pure, so it
 * is tested on its own (scripts/test-run-chronicle.mjs); the History page's Chronicle window shows it.
 */
import type { Battle, BattleUnit, Unit } from "../../api";

/** What happened, in a few words each; names are the units' names as the battle recorded them. */
export type Happening =
  /** The army in the run's first recorded battle. */
  | { kind: "army"; names: string[] }
  /** Units in the army for the first time. */
  | { kind: "joined"; names: string[] }
  | { kind: "class"; name: string; from: string; to: string }
  | { kind: "mastered"; name: string; classes: string[] }
  /** The first unit to reach this level (10, 20, ...). */
  | { kind: "milestone"; name: string; level: number }
  | { kind: "fell"; name: string; by: string | null; turn: number | null };

export interface ChronicleEntry {
  battle: Battle;
  title: string;
  /** What changed since the battle before, as this battle found the army. */
  before: Happening[];
  /** What happened in it. */
  during: Happening[];
}

/** How the page names a battle (battle/scenarios.ts `battleName`), passed in to keep this pure. */
export type NameBattle = (battle: Battle) => { title: string };

/** The levels a milestone is marked at. */
export const MILESTONE_STEP = 10;

/** Your army's units in a battle: guests fight alongside without being in it. */
const army = (b: Battle): BattleUnit[] => b.units.filter((u) => !u.guest);

/**
 * The chronicle of `battles` (finished ones, any order), oldest first. `units` is the run's roster, for who fell where.
 * A battle that's still on is left out.
 */
export function runChronicle(battles: readonly Battle[], units: readonly Unit[], name: NameBattle): ChronicleEntry[] {
  const done = battles.filter((b) => b.ended_at && !b.active).sort((a, b) => a.started_at.localeCompare(b.started_at));
  const seen = new Map<string, string>(); // unit key -> class in the last battle it was in
  let mastered: Map<string, Set<string>> | null = null;
  let highest = 0;
  const fellIn = new Map<string, Unit[]>();
  for (const u of units) {
    const id = u.death?.battle_id;
    if (id) fellIn.set(id, [...(fellIn.get(id) ?? []), u]);
  }

  return done.map((b, index) => {
    const before: Happening[] = [];
    const here = army(b);
    const fresh = here.filter((u) => !seen.has(u.key));
    if (index === 0) {
      if (here.length) before.push({ kind: "army", names: here.map((u) => u.name) });
    } else if (fresh.length) {
      before.push({ kind: "joined", names: fresh.map((u) => u.name) });
    }
    for (const u of here) {
      const was = seen.get(u.key);
      if (was && u.class_name && was !== u.class_name) before.push({ kind: "class", name: u.name, from: was, to: u.class_name });
    }

    // Masteries from the roster as it stood before this battle, against the one before the last battle that had it.
    const snapshot = b.roster_snapshot;
    if (snapshot) {
      const now = new Map(Object.values(snapshot).map((u) => [u.key, new Set(u.mastered_classes ?? [])] as const));
      if (mastered) {
        for (const u of Object.values(snapshot)) {
          if (!u.mastered_classes) continue;
          const had = mastered.get(u.key);
          if (!had) continue;
          const added = u.mastered_classes.filter((c) => !had.has(c));
          if (added.length) before.push({ kind: "mastered", name: u.name, classes: added });
        }
      }
      mastered = now;
    }

    // At the first battle, the levels the army started at are where the milestones count from.
    if (index === 0) highest = Math.max(0, ...here.map((u) => u.start_level ?? 0));
    const during: Happening[] = [];
    const top = here.reduce<BattleUnit | null>((best, u) => (!best || u.level > best.level || (u.level === best.level && u.name < best.name) ? u : best), null);
    if (top) {
      for (let level = (Math.floor(highest / MILESTONE_STEP) + 1) * MILESTONE_STEP; level <= top.level; level += MILESTONE_STEP) {
        const first = here.filter((u) => u.level >= level).sort((a, c) => c.level - a.level || a.name.localeCompare(c.name))[0];
        during.push({ kind: "milestone", name: first.name, level });
      }
      highest = Math.max(highest, top.level);
    }
    for (const u of fellIn.get(b.id) ?? []) during.push({ kind: "fell", name: u.name, by: u.death?.by ?? null, turn: u.death?.turn ?? null });

    for (const u of here) if (u.class_name) seen.set(u.key, u.class_name);
    return { battle: b, title: name(b).title, before, during };
  });
}

const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** A happening in a sentence. */
export function happeningText(h: Happening): string {
  switch (h.kind) {
    case "army":
      return `The army: ${list(h.names)}`;
    case "joined":
      return `${list(h.names)} joined`;
    case "class":
      return `${h.name} went from ${h.from} to ${h.to}`;
    case "mastered":
      return `${h.name} mastered ${list(h.classes)}`;
    case "milestone":
      return `${h.name} is the first to reach level ${h.level}`;
    case "fell":
      return `${h.name} fell${h.turn !== null ? ` on turn ${h.turn}` : ""}${h.by ? `, to ${h.by}` : ""}`;
  }
}

/** The run's chronicle in numbers, for its heading. */
export function chronicleTotals(entries: readonly ChronicleEntry[]): { battles: number; seconds: number; fallen: number; divinePulses: number } {
  return {
    battles: entries.length,
    seconds: entries.reduce((n, e) => n + e.battle.seconds, 0),
    fallen: entries.reduce((n, e) => n + e.during.filter((h) => h.kind === "fell").length, 0),
    divinePulses: entries.reduce((n, e) => n + e.battle.divine_pulses, 0),
  };
}

/** Taller than this (in pixels), browsers refuse to make a picture. */
export const MAX_PICTURE_PX = 16000;
/** The scale the chronicle's picture is saved at: twice its size on the page, or once when that would be too tall. */
export const chronicleScale = (height: number): number => (height * 2 > MAX_PICTURE_PX ? 1 : 2);
