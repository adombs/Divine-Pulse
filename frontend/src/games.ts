import type { GameId, RunSummary } from "./api";

/** What a game has that pages draw only for it: Three Houses' eBST (offense and defense types), battalions and routes. */
export interface GameFeatures {
  ebst: boolean;
  battalions: boolean;
  routes: boolean;
}

/** Each game's features, as Divine Pulse reads them (Awakening has none of Three Houses' own yet). */
export const GAME_FEATURES: Record<GameId, GameFeatures> = {
  fe3h: { ebst: true, battalions: true, routes: true },
  fea: { ebst: false, battalions: false, routes: false },
};

/** A run's game's features; no run, or a game this build doesn't know, is Three Houses (as runs from before 2.0 are). */
export function featuresOf(run: Pick<RunSummary, "game"> | null | undefined): GameFeatures {
  return GAME_FEATURES[run?.game ?? "fe3h"] ?? GAME_FEATURES.fe3h;
}
