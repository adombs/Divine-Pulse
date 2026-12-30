/** How the Roster was left: its sorted column and direction, and Displayed or Base stats. Tested by scripts/test-roster.mjs. */
export interface RosterView<K extends string> {
  sort: { key: K; dir: 1 | -1 };
  mode: "displayed" | "base";
}

/** The saved view, each part falling back to the default when it is missing or no longer exists. */
export function readRosterView<K extends string>(raw: string | null, keys: readonly K[], fallback: RosterView<K>): RosterView<K> {
  let saved: { sort?: { key?: unknown; dir?: unknown }; mode?: unknown } | null = null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    /* not ours: the defaults */
  }
  const { key, dir } = saved?.sort ?? {};
  return {
    sort: keys.includes(key as K) && (dir === 1 || dir === -1) ? { key: key as K, dir } : fallback.sort,
    mode: saved?.mode === "displayed" || saved?.mode === "base" ? saved.mode : fallback.mode,
  };
}

/**
 * The Roster's hidden columns, as saved: only known columns, each once, and never all of them (a table with nothing
 * but names would leave no way to read a stat). Until the player has chosen, `initial` are hidden.
 */
export function readHiddenColumns<K extends string>(raw: string | null, columns: readonly K[], initial: readonly K[] = []): K[] {
  let saved: unknown = null;
  try {
    saved = raw === null ? null : JSON.parse(raw);
  } catch {
    saved = null;
  }
  if (!Array.isArray(saved)) return [...initial];
  const hidden = columns.filter((c) => saved.includes(c));
  return hidden.length >= columns.length ? [...initial] : hidden;
}
