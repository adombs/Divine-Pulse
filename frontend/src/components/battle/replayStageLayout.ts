/** How a replay export's frame is laid out (ReplayExport.tsx): the room the map gets beside or under the log, and the camera's view in tiles. */

import type { Zoom } from "./Minimap";
import { logBeside, STAGE, type Orientation } from "./replayExportOptions";

/** The frame's padding, the gap between its parts, the title strip's height (a line taller in the narrow frames), the map
 * frame's own padding and border, and the least room the log keeps (px). */
const PAD = 16;
const GAP = 12;
export const TITLE_H: Record<Orientation, number> = { landscape: 46, wide: 46, portrait: 76, feed: 76 };
const MAP_FRAME = 14;
const LOG_MIN: Record<Orientation, number> = { landscape: 380, wide: 380, portrait: 360, feed: 240 };

/** The most room the map can have: the whole height (log beside) or width (log under) and all but the log's least; with
 * no log, everything under the title. */
function mapRoom(orientation: Orientation, logShown: boolean): [number, number] {
  const [width, height] = STAGE[orientation];
  const innerW = width - 2 * PAD;
  const innerH = height - 2 * PAD - TITLE_H[orientation] - GAP;
  if (!logShown) return [innerW - MAP_FRAME, innerH - MAP_FRAME];
  return logBeside(orientation)
    ? [innerW - GAP - LOG_MIN[orientation] - MAP_FRAME, innerH - MAP_FRAME]
    : [innerW - MAP_FRAME, innerH - GAP - LOG_MIN[orientation] - MAP_FRAME];
}

/**
 * The camera's view in tiles at a zoom level: the whole map zoomed out; zoomed in, `tiles` along the map's short side
 * of the frame and as many along the long side as the room there holds, so the map fills all the room it can.
 */
export function viewSize(orientation: Orientation, logShown: boolean, tiles: number, board: { w: number; h: number }): [number, number] {
  if (!tiles) return [board.w + 0.3, board.h + 0.3];
  const [w, h] = mapRoom(orientation, logShown);
  const wide = logShown ? logBeside(orientation) : w >= h;
  const across = wide ? tiles * (w / h) : tiles;
  const down = wide ? tiles : tiles * (h / w);
  return [Math.min(across, board.w), Math.min(down, board.h)];
}

/** The view `size` tiles big centred on (cx, cy), kept inside the map (null: the whole map is in view). A view wider or
 * taller than the map (widened to hold several moves) is centred on it that way. */
export function viewAround([cx, cy]: [number, number], [w, h]: [number, number], board: { w: number; h: number }): Zoom | null {
  if (w >= board.w && h >= board.h && w <= board.w + 0.3 && h <= board.h + 0.3) return null;
  const place = (c: number, size: number, edge: number) => (size >= edge ? (edge - size) / 2 : Math.max(0, Math.min(edge - size, c - size / 2)));
  return { w, h, x0: place(cx, w, board.w), y0: place(cy, h, board.h) };
}

/** A view `size` big, widened (keeping its shape) until all of `follow` fits with a tile to spare on each side, up to the
 * whole map. */
export function fitView(follow: [number, number][], [w, h]: [number, number], board: { w: number; h: number }): [number, number] {
  if (!follow.length) return [w, h];
  const xs = follow.map(([x]) => x);
  const ys = follow.map(([, y]) => y);
  const need = Math.max(1, (Math.max(...xs) - Math.min(...xs) + 3) / w, (Math.max(...ys) - Math.min(...ys) + 3) / h);
  // Never wider than it takes to show the whole map.
  const k = Math.min(need, Math.max(1, (board.w + 0.3) / w, (board.h + 0.3) / h));
  return [w * k, h * k];
}

/** A frame's grid (set inline): its tracks, and with no log, its own areas and no gaps. */
export interface StageLayout {
  columns: string;
  rows: string;
  areas?: string;
  gap?: number;
}

/**
 * The rows and columns of a frame: the title strip across the top, then the map on the left and the log beside it
 * (16:9, 1.91:1), or the map and the log under it (9:16, 4:5). The map gets what its view's shape needs (`aspect`, its
 * width over its height) of the room `mapRoom` allows; the log, the rest. With no log, the map is centred under the
 * title at exactly its size, so the condensed log's corner is the map's.
 */
export function stageLayout(orientation: Orientation, logShown: boolean, aspect: number): StageLayout {
  const [w, h] = mapRoom(orientation, logShown);
  if (!logShown) {
    return { columns: "minmax(0, 1fr)", rows: `${TITLE_H[orientation]}px minmax(0, 1fr)`, areas: '"title" "map"' };
  }
  if (logBeside(orientation)) {
    const mapW = Math.round(Math.min(h * aspect, w) + MAP_FRAME);
    return { columns: `${mapW}px minmax(0, 1fr)`, rows: `${TITLE_H[orientation]}px minmax(0, 1fr)` };
  }
  const mapH = Math.round(Math.min(w / aspect, h) + MAP_FRAME);
  return { columns: "minmax(0, 1fr)", rows: `${TITLE_H[orientation]}px ${mapH}px minmax(0, 1fr)` };
}

/** Where the video stands: a beat, and how far into it (ms). */
export interface Moment {
  beat: number;
  elapsed: number;
}

/** The middle of the tiles a camera follows (the map's middle when there are none), as useMapCamera centres them. */
export function centre(follow: [number, number][], w: number, h: number): [number, number] {
  if (!follow.length) return [w / 2, h / 2];
  const xs = follow.map(([x]) => x + 0.5);
  const ys = follow.map(([, y]) => y + 0.5);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

export const easeInOut = (k: number) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, k)))) / 2;
