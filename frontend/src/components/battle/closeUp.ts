/** The close-up of a battle's map that its card in History and its result picture show. */
import type { Board } from "./map";
import type { Zoom } from "./Minimap";

/** The thumbnail's shape, square like its frame, and the fewest tiles across it shows. */
const ASPECT = 1;
const MIN_TILES = 10;

/** The part of the map around the units still standing (all of them when none are), in the thumbnail's shape. */
export function closeUp(board: Board): Zoom | null {
  const standing = board.pieces.filter((p) => !p.down);
  const pieces = standing.length ? standing : board.pieces;
  if (!pieces.length) return null;
  const xs = pieces.map((p) => p.x);
  const ys = pieces.map((p) => p.y);
  const pad = 1.5;
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  let w = Math.max(...xs) + 1 + pad - x0;
  let h = Math.max(...ys) + 1 + pad - y0;
  w = Math.max(w, h * ASPECT, MIN_TILES);
  h = w / ASPECT;
  w = Math.min(w, board.w);
  h = Math.min(h, board.h);
  if (w >= board.w && h >= board.h) return null;
  const cx = (Math.min(...xs) + Math.max(...xs) + 1) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys) + 1) / 2;
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
  return { w, h, x0: clamp(cx - w / 2, board.w - w), y0: clamp(cy - h / 2, board.h - h) };
}
