/**
 * A run's achievements (#566): goals the run reaches on its own as it is played, each found in the recorded battles
 * and earned at the first battle that reaches it. Built on the run's chronicle (runChronicle.ts), so falls, joins,
 * masteries and level milestones are counted the same way History and the Chronicle count them. A battle quit, restarted
 * or lost (battleCleared.ts) earns no chapter goal and no streak. Pure; tested by
 * scripts/test-run-achievements.mjs.
 */
import type { Battle } from "../../api";
import type { ChronicleEntry } from "./runChronicle";
import { wasCleared } from "../../battleCleared.ts";

export interface Achievement {
  id: string;
  title: string;
  /** What it takes, in a sentence. */
  goal: string;
}

export interface AchievementState extends Achievement {
  /** The battle that earned it, or null while it is still open. */
  earned: Battle | null;
  /** How far an open one has got, when that can be counted. */
  progress: { have: number; need: number } | null;
  /** The run can't earn it any more. */
  missed: boolean;
}

/** The numbers the goals ask for. */
const STREAK = 5;
const FOES = 100;
const MANY_DEFEATS = 5;
const ARMY = 15;
const CAREFUL = 10;

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "flawless", title: "Nobody fell", goal: "Clear a chapter with no one falling" },
  { id: "no-pulse", title: "No rewinds", goal: "Clear a chapter without Divine Pulse" },
  { id: "clean-sweep", title: "Clean sweep", goal: "Clear a chapter with no one falling and no Divine Pulse" },
  { id: "one-unit-army", title: "One-unit army", goal: `Kill ${MANY_DEFEATS} enemies with one unit in a single battle` },
  { id: "steady", title: "Steady hands", goal: `Clear ${STREAK} battles in a row with no one falling` },
  { id: "careful", title: "Everyone came home", goal: `Clear ${CAREFUL} battles without losing anyone for good` },
  { id: "hundred", title: "A hundred down", goal: `Kill ${FOES} enemies over the run` },
  { id: "army", title: "A full army", goal: `Field ${ARMY} different units over the run` },
  { id: "mastery", title: "First mastery", goal: "Master a class" },
  { id: "level-20", title: "Seasoned", goal: "Have a unit at level 20" },
  { id: "level-30", title: "Veteran", goal: "Have a unit at level 30" },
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
  let level = 0;
  const fielded = new Set<string>();

  for (const { battle: b, before, during } of entries) {
    const cleared = wasCleared(b);
    const falls = during.filter((h) => h.kind === "fell");
    const fellNone = falls.length === 0;
    if (cleared && isChapter(b)) {
      if (fellNone) earn("flawless", b);
      if (!b.divine_pulses) earn("no-pulse", b);
      if (fellNone && !b.divine_pulses) earn("clean-sweep", b);
    }
    const defeats = armyDefeats(b);
    if ([...defeats.values()].some((n) => n >= MANY_DEFEATS)) earn("one-unit-army", b);
    for (const n of defeats.values()) foes += n;
    if (foes >= FOES) earn("hundred", b);

    if (cleared) {
      streak = fellNone ? streak + 1 : 0;
      bestStreak = Math.max(bestStreak, streak);
      if (streak >= STREAK) earn("steady", b);
    }

    if (falls.some((h) => h.kind === "fell" && h.lost)) lostForGood = true;
    if (cleared && !lostForGood) {
      battlesWithoutLoss += 1;
      if (battlesWithoutLoss >= CAREFUL) earn("careful", b);
    }

    for (const u of b.units ?? []) {
      if (u.guest) continue;
      fielded.add(u.key);
      level = Math.max(level, u.level ?? 0);
    }
    if (fielded.size >= ARMY) earn("army", b);

    if (before.some((h) => h.kind === "mastered")) earn("mastery", b);
    // The level itself, not the chronicle's milestone: an army first recorded past it has it too.
    if (level >= 20) earn("level-20", b);
    if (level >= 30) earn("level-30", b);
  }

  const missed = (id: string) => id === "careful" && lostForGood;
  const progress: Record<string, AchievementState["progress"]> = {
    steady: { have: bestStreak, need: STREAK },
    careful: { have: battlesWithoutLoss, need: CAREFUL },
    hundred: { have: foes, need: FOES },
    army: { have: fielded.size, need: ARMY },
    "level-20": { have: level, need: 20 },
    "level-30": { have: level, need: 30 },
  };
  return ACHIEVEMENTS.map((a) => {
    const won = earned.get(a.id) ?? null;
    const gone = !won && missed(a.id);
    return { ...a, earned: won, missed: gone, progress: won || gone ? null : progress[a.id] ?? null };
  });
}
