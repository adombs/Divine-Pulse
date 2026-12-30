/** What the Archive's class table and class cards share (ClassesPage.tsx, ClassCard.tsx, ArchiveTables.tsx): the stat views and how their figures read, and how columns sort. */

import { gameLanguageLocale } from "../../gameLanguage";

export const compareValues = (a: number | string, b: number | string) => typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), gameLanguageLocale());

export type View = "growths" | "boosts" | "bases";

export const VIEW_LABEL: Record<View, string> = { growths: "Growth Rates", boosts: "Stat Boosts", bases: "Base Stats" };
export const VIEW_HINT: Record<View, string> = {
  growths: "Added to the character's own growth rates while in the class.",
  boosts: "Added to the character's stats while in the class (not kept after changing class). Mounted extras in brackets.",
  bases: "Minimum stats in the class: on changing into it, any lower stat is raised to this for good.",
};

export function fmt(v: number, view: View): string {
  if (view === "bases") return String(v);
  return v === 0 ? "·" : v > 0 ? `+${v}` : String(v);
}
