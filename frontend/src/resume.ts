/**
 * Where I left off (Settings → Appearance → On start): the run and address last open, kept in this browser's storage
 * so a restart or reload can load that run and reopen the page. Tested by scripts/test-resume.mjs.
 */
import { fromHash, toHash, type Route } from "./routes.ts";

export const LAST_PLACE_KEY = "divine-pulse-last-place";

export interface Place {
  run: string;
  hash: string;
}

/** What to keep for this route while `run` is loaded. Settings isn't kept: a restart reopens the page before it. */
export function placeToKeep(route: Route, run: string | null): Place | null {
  if (!run || route.page === "settings") return null;
  return { run, hash: toHash(route) };
}

/** The kept place, or null when none was kept or it isn't ours. */
export function readLastPlace(raw: string | null): Place | null {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!saved || typeof saved !== "object") return null;
  const { run, hash } = saved as { run?: unknown; hash?: unknown };
  if (typeof run !== "string" || !run || typeof hash !== "string" || !hash.startsWith("#/") || hash.length > 500) return null;
  return { run, hash };
}

/**
 * Where to reopen: the kept address, when it was kept for the run that is still the server's active run and that run
 * still exists. Null (stay on Home, as without the setting) otherwise.
 */
export function resumeRoute(place: Place | null, runIds: readonly string[], activeRunId: string | null): Route | null {
  if (!place || !activeRunId || place.run !== activeRunId || !runIds.includes(activeRunId)) return null;
  return fromHash(place.hash);
}
