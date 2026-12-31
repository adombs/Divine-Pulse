/**
 * What the picture of a run's achievements says (AchievementsPicture.tsx): the earned ones first, in the order they
 * were earned, each with its battle, then the open ones with how far they've got. Pure; tested by
 * scripts/test-achievements-picture.mjs.
 */
import type { Battle } from "../../api";
import type { AchievementState } from "./runAchievements";

/** The picture's width, as wide as a battle's picture. */
export const ACHIEVEMENTS_PICTURE_W = 1200;

export interface PictureAchievement {
  id: string;
  title: string;
  goal: string;
  earned: boolean;
  /** The battle that earned it, how far it has got, or why it can't be earned; "" when there is nothing to say. */
  foot: string;
  /** When it was earned. */
  date: string;
  /** How far an open one has got, 0 to 1. */
  share: number | null;
}

/** The earned ones in the order they were earned, then the open ones in the list's own order. */
export function inEarnedOrder(list: readonly AchievementState[]): { earned: AchievementState[]; open: AchievementState[] } {
  return {
    earned: list.filter((a) => a.earned).sort((a, b) => a.earned!.started_at.localeCompare(b.earned!.started_at)),
    open: list.filter((a) => !a.earned),
  };
}

/** The achievements each battle earned, by battle id, in the list's order: the Chronicle's badges. */
export function achievementsByBattle(list: readonly AchievementState[]): Map<string, AchievementState[]> {
  const out = new Map<string, AchievementState[]>();
  for (const a of list) if (a.earned) out.set(a.earned.id, [...(out.get(a.earned.id) ?? []), a]);
  return out;
}

export function achievementsPicture(
  list: readonly AchievementState[],
  titleOf: (b: Battle) => string,
  dateOf: (b: Battle) => string = (b) => new Date(b.started_at).toLocaleDateString(),
): { count: string; achievements: PictureAchievement[] } {
  const { earned, open } = inEarnedOrder(list);
  return {
    count: `${earned.length} of ${list.length} achievements`,
    achievements: [...earned, ...open].map((a) => ({
      id: a.id,
      title: a.title,
      goal: a.goal,
      earned: !!a.earned,
      foot: a.earned ? titleOf(a.earned) : a.missed ? "A unit was lost for good" : a.progress ? `${a.progress.have} of ${a.progress.need}` : "",
      date: a.earned ? dateOf(a.earned) : "",
      share: a.progress ? Math.max(0, Math.min(1, a.progress.have / a.progress.need)) : null,
    })),
  };
}

export const achievementsFilename = (run?: string | null) => `${run?.trim() || "Run"} achievements.png`;
