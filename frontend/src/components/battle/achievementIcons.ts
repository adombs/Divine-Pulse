/** Each achievement's icon, by its id (runAchievements.ts), on History's Achievements tab and in its picture. */
import { CONCEPT_ICON } from "../../icons/concepts";
import type { IconName } from "../Icon";

export const ACHIEVEMENT_ICON: Record<string, IconName> = {
  flawless: CONCEPT_ICON.alive,
  "no-pulse": CONCEPT_ICON.pulse,
  "clean-sweep": CONCEPT_ICON.done,
  "one-unit-army": CONCEPT_ICON.attack,
  steady: CONCEPT_ICON.equipment,
  careful: CONCEPT_ICON.home,
  hundred: CONCEPT_ICON.defeat,
  army: CONCEPT_ICON.roster,
  mastery: CONCEPT_ICON.mastery,
  "level-20": CONCEPT_ICON.levelUp,
  "level-30": CONCEPT_ICON.critical,
};
