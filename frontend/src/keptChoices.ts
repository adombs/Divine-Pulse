/** Choices a page keeps between visits in the window's storage. Tested by scripts/test-kept-choices.mjs. */
import { useEffect, useState } from "react";

function parse(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? "null");
  } catch {
    return null; // not ours: the default
  }
}

/** The saved values that still exist, in the order of `known`; nothing when none was saved. */
export function readKeptList<T>(raw: string | null, known: readonly T[]): T[] {
  const saved = parse(raw);
  return Array.isArray(saved) ? known.filter((k) => saved.includes(k)) : [];
}

/** A saved name checked later against what exists (a class, say), or "" when none was saved. */
export function readKeptName(raw: string | null): string {
  const saved = parse(raw);
  return typeof saved === "string" ? saved.slice(0, 200) : "";
}

/** The saved value if it still exists, else `fallback`. */
export function readKeptOne<T>(raw: string | null, known: readonly T[], fallback: T): T {
  const saved = parse(raw);
  return known.includes(saved as T) ? (saved as T) : fallback;
}

/** A saved sorted column and direction, or `fallback` when the column no longer exists. */
export function readKeptSort<K extends string>(raw: string | null, columns: readonly K[], fallback: { key: K; dir: 1 | -1 }): { key: K; dir: 1 | -1 } {
  const saved = parse(raw) as { key?: unknown; dir?: unknown } | null;
  if (!saved || typeof saved !== "object" || !columns.includes(saved.key as K) || (saved.dir !== 1 && saved.dir !== -1)) return fallback;
  return { key: saved.key as K, dir: saved.dir };
}

export function storedRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keep `value` under `key`; when storage is unavailable it lasts until the page is left. */
export function keepChoice(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable.
  }
}

/** What shows each kept choice now, so an Undo that comes after its page was left and opened again still reaches it. */
const shown = new Map<string, Set<(next: unknown) => void>>();
/** Calls `show` with each value chosen for `key` from now on; returns how to stop. */
export function watchKept(key: string, show: (next: unknown) => void): () => void {
  const watching = shown.get(key) ?? new Set();
  shown.set(key, watching.add(show));
  return () => { watching.delete(show); };
}
export function tellKept(key: string, next: unknown): void {
  shown.get(key)?.forEach((show) => show(next));
}

/**
 * `change` on top of what is kept under `key` now, for an Undo that may come after its page was left: that page's own
 * copy (`last`) misses what was chosen since, and is only used when nothing is stored.
 */
export function changeKept<T extends object>(key: string, read: (raw: string | null) => T, last: T, change: Partial<T>): T {
  const raw = storedRaw(key);
  return { ...(raw === null ? last : read(raw)), ...change };
}

/**
 * State kept under `key`: `read` turns the stored text into a value (see readKeptList, readKeptOne). With `fresh`
 * the page starts from `read(null)`, as when it opens on a linked entry, but later choices are still kept.
 */
export function useKept<T>(key: string, read: (raw: string | null) => T, fresh = false): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => read(fresh ? null : storedRaw(key)));
  useEffect(() => watchKept(key, (next) => setValue(() => next as T)), [key]);
  const set = (next: T) => {
    setValue(() => next);
    tellKept(key, next);
    keepChoice(key, next);
  };
  return [value, set];
}
