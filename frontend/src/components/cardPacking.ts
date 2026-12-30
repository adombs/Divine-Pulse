/** Packing a loadout card's pieces into columns (Export Team), kept apart from the card so it can be tested alone. */

/** The space between pieces in a column (px). */
export const PIECE_GAP = 2;

/**
 * Packs pieces of the given heights into columns no taller than `room`, in order: a piece that doesn't fit starts the
 * next column, and so does a title whose first line wouldn't fit under it. A section's lines carry straight on into
 * the next column (its title isn't shown again). A piece taller than the room gets a column of its own.
 */
export function packColumns(heights: number[], titles: boolean[], room: number): number[][] {
  const columns: number[][] = [[]];
  let used = 0;
  heights.forEach((h, i) => {
    const need = titles[i] && i + 1 < heights.length ? h + PIECE_GAP + heights[i + 1] : h;
    if (used > 0 && used + PIECE_GAP + need > room) {
      columns.push([]);
      used = 0;
    }
    columns[columns.length - 1].push(i);
    used += (used > 0 ? PIECE_GAP : 0) + h;
  });
  return columns;
}

/**
 * Packs pieces into at most `maxColumns` columns, as short as that allows (the least room that does it), for the
 * video's tall frames, where a card narrower and taller than the image's is the one that can be read.
 */
export function packWithin(heights: number[], titles: boolean[], maxColumns: number): number[][] {
  const total = heights.reduce((n, h) => n + h + PIECE_GAP, 0);
  for (let room = Math.max(heights[0] ?? 0, 1); room < total; room += 4) {
    const columns = packColumns(heights, titles, room);
    if (columns.length <= maxColumns) return columns;
  }
  return [heights.map((_, i) => i)];
}

/** The most times one card packs its pieces before it keeps the packing it has. */
export const MAX_PACKS = 4;

/** The heights a card has packed from since it last settled (or since what it shows changed). */
export type PackingPasses = { packed: string[] };

/**
 * Whether a card should pack its pieces again from the heights just measured. Not for the heights it last packed from
 * (it has settled), nor for heights it already packed from on an earlier pass or past MAX_PACKS passes: a piece whose
 * height changes with its column would otherwise flip the card between two packings for ever, which React stops by
 * taking the whole page down. The card then keeps the packing it shows.
 */
export function shouldPack(passes: PackingPasses, heights: number[]): boolean {
  const key = heights.join(",");
  const last = passes.packed[passes.packed.length - 1];
  if (key === last) {
    passes.packed = [key];
    return false;
  }
  if (passes.packed.includes(key) || passes.packed.length >= MAX_PACKS) return false;
  passes.packed.push(key);
  return true;
}
