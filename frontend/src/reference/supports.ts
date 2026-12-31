/**
 * Support data (who supports whom, which ranks, when each rank can be unlocked) plus the monastery
 * activities that raise supports (gifts, lost items, meals).
 */
import { onGameAssetsChange } from "../gameAssets";
import { loadImportedSupports } from "./gameData";
import { shareImport } from "./sharedImport";
import { useSharedImport } from "./useSharedImport";
import wiki from "./wiki/fe-wiki.json";
import structure from "./structure.json";
import type { SupportPair } from "./supportRules";

// The rules (ranks, route locks, endings, Linked Attack pairs) are in supportRules.ts, which tests can load on its own.
export { ROUTES, RULES, SUPPORT_RANKS, hasEnding, pairRoutes } from "./supportRules";
export type { RouteId, SupportPair, SupportRank } from "./supportRules";

export interface MonasteryPerson {
  lost_items?: string[];
  liked_gifts?: string[];
  disliked_gifts?: string[];
  liked_meals?: string[];
  disliked_meals?: string[];
}

export interface SupportData {
  names: Record<string, string>;
  pairs: SupportPair[];
  people: Record<string, MonasteryPerson>;
  meals: { id: string; name: string; ingredients?: { id: number; name: string; quantity: number }[]; preferences?: boolean }[];
}

const shared = shareImport<SupportData>(() => loadImportedSupports(wiki.supports, structure.excludedSupportPairs), onGameAssetsChange);

export function useSupports(): SupportData | null {
  return useSharedImport(shared);
}
