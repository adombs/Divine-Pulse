/** The run's date and Byleth's professor level in words (RunSummary.calendar). Pure (scripts/test-game-calendar.mjs). */
import type { CalendarState } from "./api";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "July 26", or "Jul 26" where room is short. */
export const gameDate = (c: Pick<CalendarState, "month" | "day">, short = false): string => `${short ? MONTHS[c.month - 1].slice(0, 3) : MONTHS[c.month - 1]} ${c.day}`;

/** "Professor level D+: 2,390 experience to the next (4,010 of 6,400)". */
export function professorText({ professor: p }: Pick<CalendarState, "professor">): string {
  const n = (value: number) => value.toLocaleString("en");
  return p.next_at === null
    ? `Professor level ${p.level}, the highest`
    : `Professor level ${p.level}: ${n(p.next_at - p.exp)} experience to the next (${n(p.exp)} of ${n(p.next_at)})`;
}
