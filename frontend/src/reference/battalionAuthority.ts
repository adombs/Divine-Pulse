/**
 * A battalion's Authority rank: the rank a unit needs to lead it. The game asks only whole ranks (E, D, C, B, A), read
 * from the player's game files. Pure, so it is tested on its own (scripts/test-weapon-ranks.mjs); the Archive's
 * Battalions tab shows it.
 */
import type { Unit } from "../api";
import { onRoster } from "../roster.ts";
import { WEAPON_RANKS } from "./weaponRanks.ts";

export const BATTALION_RANKS = ["E", "D", "C", "B", "A"] as const;
export type BattalionRank = (typeof BATTALION_RANKS)[number];

const rankAt = (rank: string | undefined | null) => WEAPON_RANKS.findIndex((r) => r === rank);

/** Any includes battalions whose rank isn't known; a limit includes only known ranks at or below it. */
export function withinAuthority(rank: string | undefined, maximum: BattalionRank | null): boolean {
  if (maximum === null) return true;
  const at = rankAt(rank);
  return at >= 0 && at <= rankAt(maximum);
}

/** Sort position for the Authority column: unknown ranks after every known one. */
export const authorityOrder = (rank: string | undefined) => {
  const at = rankAt(rank);
  return at < 0 ? WEAPON_RANKS.length : at;
};

/** The run's living units on the Roster whose Authority rank reaches the battalion's, by name. Empty when the rank isn't known. */
export function canLead(units: readonly Unit[], authority: string | undefined): Unit[] {
  const needed = rankAt(authority);
  if (needed < 0) return [];
  return units
    .filter((u) => !u.death && onRoster(u) && rankAt(u.skills?.authority?.rank) >= needed)
    .sort((a, b) => a.name.localeCompare(b.name));
}
