/**
 * A unit's classes over the run: each class they were in, from the first battle to the last that recorded it, and how
 * many battles they were in as it. Class changes at the monastery aren't recorded, so a change shows at the next battle
 * the unit was in. Pure, so it is tested on its own (scripts/test-class-history.mjs); the Roster's unit card shows it.
 */
import type { Battle } from "../../api";
import { runBattles } from "../battle/stats";

export interface ClassStint {
  className: string;
  first: Battle;
  last: Battle;
  battles: number;
}

/** The classes `unitKey` was in over the run's finished battles, oldest first. Going back to a class is a new stint. */
export function classHistory(battles: readonly Battle[], unitKey: string): ClassStint[] {
  const stints: ClassStint[] = [];
  for (const battle of [...runBattles([...battles])].reverse()) {
    const unit = battle.units.find((u) => u.key === unitKey && !u.guest);
    if (!unit || !unit.class_name) continue;
    const now = stints[stints.length - 1];
    if (now && now.className === unit.class_name) {
      now.last = battle;
      now.battles += 1;
    } else stints.push({ className: unit.class_name, first: battle, last: battle, battles: 1 });
  }
  return stints;
}
