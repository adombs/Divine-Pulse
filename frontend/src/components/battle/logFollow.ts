/** Keeping the battle log on its newest row while nothing is being replayed, and which rows a replay hasn't reached yet
 * (parts.tsx's ItemList). Pure functions. */

/** A scroller's place, as the element has it. */
export interface ScrollPlace {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** How near the bottom still counts as at it (px). */
const NEAR = 24;

export const atBottom = (p: ScrollPlace): boolean => p.scrollHeight - p.clientHeight - p.scrollTop <= NEAR;

/** Whether the log keeps following after a scroll from `before` (its scrollTop then): reaching the bottom starts it,
 * scrolling up away from there stops it, and anything else (the glide down to a new row) leaves it as it was. */
export function followsAfterScroll(following: boolean, before: number, now: ScrollPlace): boolean {
  if (atBottom(now)) return true;
  return now.scrollTop < before ? false : following;
}

/** Which rows are still to come at beat `current` (null: none, the battle as it stands), from each row's own beat. A row
 * without one (a level-up, which the tracker logs beside the fight that earned it) goes with the row before it. */
export function futureRows(beats: readonly (number | null | undefined)[], current: number | null | undefined): boolean[] {
  let last: number | null = null;
  return beats.map((beat) => {
    if (beat != null) last = beat;
    return current != null && last !== null && last > current;
  });
}
