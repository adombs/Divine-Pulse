// Assets extracted from the user's own game dump, served by the backend under /game-assets/ (see
// docs/api-contracts.md "Game assets"). Missing content is an explicit sentinel,
// also reported to the application's game-file alert. It never selects substitute art.
import { companionHeaders } from "./companion.ts";
import { assertAssetPath, clearAssetIssues, reportAssetIssue, RequiredGameAssetError } from "./requiredAssets.ts";

export interface GameAssetsStatus {
  available: boolean;
  /** When the import was made: a new value means the files changed. */
  created?: string;
  languages?: string[];
  /** Imported by an older version: importing again brings in data added since. */
  outdated?: boolean;
}

let status: GameAssetsStatus = { available: false };
let statusRequest: Promise<GameAssetsStatus> | null = null;
let statusGeneration = 0;
const jsonCache = new Map<string, Promise<unknown>>();
const listeners = new Set<(status: GameAssetsStatus) => void>();

export function gameAssetsStatus(): GameAssetsStatus {
  return status;
}

export function gameAssetsAvailable(): boolean {
  return status.available;
}

/** Ask the backend once (or again with refresh), e.g. at start and after an import finishes. */
export function loadGameAssetsStatus(refresh = false): Promise<GameAssetsStatus> {
  if (statusRequest && !refresh) return statusRequest;
  const request = ++statusGeneration;
  statusRequest = fetch("/api/game-assets/status", { headers: companionHeaders() })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((loaded: GameAssetsStatus | null) => {
      // A newer request started meanwhile: its answer is the one that counts, not this older one.
      if (request !== statusGeneration) return statusRequest!;
      const next = loaded && typeof loaded.available === "boolean" ? loaded : { available: false };
      const changed = next.available !== status.available || next.created !== status.created;
      status = next;
      if (changed || refresh) {
        jsonCache.clear();
        clearAssetIssues();
        listeners.forEach((listener) => listener(status));
      }
      return status;
    });
  return statusRequest;
}

/** Whether a `game_assets` event means the imported files changed: an import finished, or they were removed. Progress
 * updates during an import (every half second) don't, and reloading on them would reload every game index. */
export function gameAssetsChanged(data: unknown): boolean {
  const d = data as { available?: unknown; job?: { state?: unknown } } | null;
  return d?.job?.state === "done" || (d?.available === false && d?.job?.state !== "running");
}

/** Called with the new status whenever an import adds, replaces or removes the assets. */
export function onGameAssetsChange(listener: (status: GameAssetsStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** URL of an extracted file by its path in the output folder, e.g. "images/icons/abilities/12.png". */
export function gameAssetUrl(rel: string): string {
  assertAssetPath(rel);
  return `/game-assets/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

/** An extracted JSON file (cached until the assets change), or null when absent or unreadable. */
export function loadGameJson<T>(rel: string): Promise<T | null> {
  if (!status.available) return Promise.resolve(null);
  let request = jsonCache.get(rel);
  if (!request) {
    request = fetch(gameAssetUrl(rel))
      .then(async (response) => {
        if (!response.ok) { reportAssetIssue(rel, response.status === 404 ? "missing" : "unreadable"); return null; }
        const value: unknown = await response.json();
        if (!value || typeof value !== "object" || Array.isArray(value)) { reportAssetIssue(rel, "unreadable"); return null; }
        return value;
      })
      .catch(() => { reportAssetIssue(rel, "unreadable"); return null; });
    jsonCache.set(rel, request);
  }
  return request as Promise<T | null>;
}

/** One required category keyed by game id; {} only before import or for a valid empty category. */
export async function loadGameText(category: string, language = "ENG_U"): Promise<Record<string, string>> {
  const text = await loadGameJson<{ categories?: Record<string, Record<string, string>> }>(`text/${language}.json`);
  if (!text && status.available) throw new RequiredGameAssetError(`text/${language}.json`);
  if (!text) return {};
  const values = text.categories?.[category];
  if (!values || typeof values !== "object" || Array.isArray(values)
    || Object.entries(values).some(([key, value]) => !/^\d+$/.test(key) || typeof value !== "string")) {
    throw new RequiredGameAssetError(`text/${language}.json`, `Missing or invalid text category ${category}`);
  }
  return values;
}
