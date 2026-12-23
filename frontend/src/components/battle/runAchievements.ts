/**
 * A run's achievements (#566): goals the run reaches on its own as it is played, each found in the recorded battles
 * and earned at the first battle that reaches it. Built on the run's chronicle (runChronicle.ts), so falls, joins and
 * masteries are counted the same way History and the Chronicle count them. Levels are the units' own, so a run first
 * tracked with its army past one still earns it. Pure; tested by
 * scripts/test-run-achievements.mjs.
 */
import type { Battle } from "../../api";
import type { ChronicleEntry } from "./runChronicle";

export interface Achievement {
  id: string;
  title: string;
  /** What it takes, in a sentence. */
  goal: string;
}

export interface AchievementState extends Achievement {
  /** The battle that earned it, or null while it is still open. */
  earned: Battle | null;
  /** How far an open one has got, in a few words ("3 of 5 battles"), when that can be said. */
  progress: string | null;
}

/** The numbers the goals ask for. */
const STREAK = 5;
const FOES = 100;
const MANY_DEFEATS = 5;
const ARMY = 15;
const CAREFUL = 10;

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "flawless", title: "Nobody fell", goal: "Clear a main-story chapter with no one falling." },
  { id: "no-pulse", title: "No rewinds", goal: "Clear a main-story chapter without using Divine Pulse." },
  { id: "clean-sweep", title: "Clean sweep", goal: "Clear a main-story chapter with no one falling and no Divine Pulse." },
  { id: "one-unit-army", title: "One-unit army", goal: `Have one unit defeat ${MANY_DEFEATS} or more foes in a single battle.` },
  { id: "steady", title: "Steady hands", goal: `Fight ${STREAK} battles in a row with no one falling.` },
  { id: "careful", title: "Everyone came home", goal: `Fight ${CAREFUL} battles without losing anyone for good.` },
  { id: "hundred", title: "A hundred foes", goal: `Defeat ${FOES} foes over the run.` },
  { id: "army", title: "A full army", goal: `Field ${ARMY} different units over the run.` },
  { id: "mastery", title: "First mastery", goal: "Master a class." },
  { id: "level-20", title: "Seasoned", goal: "Have a unit reach level 20." },
  { id: "level-30", title: "Veteran", goal: "Have a unit reach level 30." },
];

/** Defeats in a battle by your army, by unit id ("a:<key>"), from its log. */
function armyDefeats(b: Battle): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of b.log ?? []) {
    const who = e.actor_id ?? null;
    if (e.kind === "defeat" && who?.startsWith("a:")) out.set(who, (out.get(who) ?? 0) + 1);
  }
  return out;
}

/**
 * Every achievement, earned or open, in ACHIEVEMENTS' order. `entries` is the run's chronicle (oldest battle first);
 * `isChapter` says whether a battle is a main-story chapter (battle/scenarios.ts, passed in to keep this pure).
 */
export function runAchievements(entries: readonly ChronicleEntry[], isChapter: (b: Battle) => boolean): AchievementState[] {
  const earned = new Map<string, Battle>();
  const earn = (id: string, b: Battle) => { if (!earned.has(id)) earned.set(id, b); };
  let streak = 0;
  let bestStreak = 0;
  let foes = 0;
  let lostForGood = false;
  let battlesWithoutLoss = 0;
  const fielded = new Set<string>();

  for (const { battle: b, before, during } of entries) {
    const falls = during.filter((h) => h.kind === "fell");
    const fellNone = falls.length === 0;
    if (isChapter(b)) {
      if (fellNone) earn("flawless", b);
      if (!b.divine_pulses) earn("no-pulse", b);
      if (fellNone && !b.divine_pulses) earn("clean-sweep", b);
    }
    const defeats = armyDefeats(b);
    if ([...defeats.values()].some((n) => n >= MANY_DEFEATS)) earn("one-unit-army", b);
    for (const n of defeats.values()) foes += n;
    if (foes >= FOES) earn("hundred", b);

    streak = fellNone ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    if (streak >= STREAK) earn("steady", b);

    if (falls.some((h) => h.kind === "fell" && h.lost)) lostForGood = true;
    if (!lostForGood) {
      battlesWithoutLoss += 1;
      if (battlesWithoutLoss >= CAREFUL) earn("careful", b);
    }

    for (const u of b.units ?? []) {
      if (u.guest) continue;
      fielded.add(u.key);
      if (u.level >= 20) earn("level-20", b);
      if (u.level >= 30) earn("level-30", b);
    }
    if (fielded.size >= ARMY) earn("army", b);

    if (before.some((h) => h.kind === "mastered")) earn("mastery", b);
  }

  const progress: Record<string, string | null> = {
    steady: `best so far: ${bestStreak} of ${STREAK}`,
    careful: lostForGood ? "a unit was lost for good" : `${battlesWithoutLoss} of ${CAREFUL} battles`,
    hundred: `${foes} of ${FOES}`,
    army: `${fielded.size} of ${ARMY}`,
  };
  return ACHIEVEMENTS.map((a) => ({ ...a, earned: earned.get(a.id) ?? null, progress: earned.has(a.id) ? null : progress[a.id] ?? null }));
}
