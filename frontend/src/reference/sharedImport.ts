/**
 * Data built from the player's import (the reference tables, the supports), built once and shared by everything that
 * shows it until the import changes. Building it takes several milliseconds and a page can hold hundreds of links that
 * each need it, so a copy per link would freeze the page. Shared means read-only: copy a list before sorting it.
 */
export interface SharedImport<T> {
  /** The data when it is already built, so what appears later has it from the start; null before that. */
  current(): T | null;
  /** The data, built on the first call after an import changes. A build that failed is tried again by the next call. */
  load(): Promise<T>;
}

/** `onChange` is onGameAssetsChange (or a stand-in in tests): what calls back whenever the imported files change. */
export function shareImport<T>(build: () => Promise<T>, onChange: (changed: () => void) => unknown): SharedImport<T> {
  let request: Promise<T> | null = null;
  let value: T | null = null;
  onChange(() => { request = null; value = null; });
  return {
    current: () => value,
    load() {
      if (request) return request;
      const started: Promise<T> = build().then(
        (built) => { if (request === started) value = built; return built; },
        (error: unknown) => { if (request === started) request = null; throw error; },
      );
      request = started;
      return started;
    },
  };
}
