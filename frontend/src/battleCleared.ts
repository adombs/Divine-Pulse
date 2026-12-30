/**
 * Whether a finished recording is a battle that was seen through, not one quit, restarted or lost. The game's result
 * isn't recorded, so this reads what is: the enemies left and how the log ends. Personal bests (the server's
 * domain/records.py `cleared`, the same rule) and achievements count only these. Pure; tested by
 * scripts/test-run-achievements.mjs.
 */
import type { Battle } from "./api";

/** Auxiliary and extra auxiliary battles, quests among them: all of the enemy has to go. */
const SIDE_BATTLES: readonly [number, number] = [61, 85];

export function wasCleared(b: Pick<Battle, "scenario" | "enemies_start" | "enemies_now" | "enemies_defeated" | "log">): boolean {
  // Not read (an older recording): given the benefit of the doubt. None defeated: it was left at once.
  if (!b.enemies_defeated) return b.enemies_defeated == null;
  if (b.enemies_now === 0) return true;
  // Its last moment is a unit of yours falling: the game was over.
  if (b.log?.[b.log.length - 1]?.kind === "fell") return false;
  const side = b.scenario != null && b.scenario >= SIDE_BATTLES[0] && b.scenario <= SIDE_BATTLES[1];
  return !(side && b.enemies_now > b.enemies_start / 2);
}
