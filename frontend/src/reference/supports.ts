/**
 * Support data (who supports whom, which ranks, when each rank can be unlocked) plus the monastery
 * activities that raise supports (gifts, lost items, meals).
 */
import { useEffect, useState } from "react";
import { onGameAssetsChange } from "../gameAssets";
import { loadImportedSupports } from "./gameData";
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

let cache: Promise<SupportData> | null = null;

export function useSupports(): SupportData | null {
  const [data, setData] = useState<SupportData | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let live = true;
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      setError(null);
      cache = loadImportedSupports(wiki.supports, structure.excludedSupportPairs);
      cache.then((d) => live && current === generation && setData(d))
        .catch((e: unknown) => { if (live && current === generation) setError(e instanceof Error ? e : new Error(String(e))); });
    };
    refresh();
    const unsubscribe = onGameAssetsChange(refresh);
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);
  if (error) throw error;
  return data;
}
