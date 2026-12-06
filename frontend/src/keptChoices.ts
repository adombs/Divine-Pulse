/** Choices a page keeps between visits in the window's storage. Tested by scripts/test-kept-choices.mjs. */
import { useState } from "react";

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

/** The saved value if it still exists, else `fallback`. */
export function readKeptOne<T>(raw: string | null, known: readonly T[], fallback: T): T {
  const saved = parse(raw);
  return known.includes(saved as T) ? (saved as T) : fallback;
}

function storedRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * State kept under `key`: `read` turns the stored text into a value (see readKeptList, readKeptOne). With `fresh`
 * the page starts from `read(null)`, as when it opens on a linked entry, but later choices are still kept.
 */
export function useKept<T>(key: string, read: (raw: string | null) => T, fresh = false): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => read(fresh ? null : storedRaw(key)));
  const set = (next: T) => {
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage unavailable: the choice lasts until the page is left.
    }
  };
  return [value, set];
}
