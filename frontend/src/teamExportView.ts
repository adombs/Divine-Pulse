/**
 * How Export Team was left for a run: its order (an order option, or "custom" with the slots as arranged by hand) and
 * the units left out. Tested by scripts/test-team-export-view.mjs.
 */
export interface TeamExportView<O extends string> {
  orderBy: O | "custom";
  /** The slots as arranged by hand (null: an empty slot); null unless the order is custom. */
  placed: (string | null)[] | null;
  left: string[];
}

/**
 * The saved view for a run, each part falling back to the default when it is missing or no longer exists. `keys`: the
 * run's units now (those since gone are dropped; those who joined since are included, placed in the first free slots).
 */
export function readTeamExportView<O extends string>(raw: string | null, keys: readonly string[], orders: readonly O[], fallback: O): TeamExportView<O> {
  let saved: { orderBy?: unknown; placed?: unknown; left?: unknown } | null = null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    /* not ours: the defaults */
  }
  const none: TeamExportView<O> = { orderBy: fallback, placed: null, left: [] };
  if (!saved || typeof saved !== "object") return none;
  const have = new Set(keys);
  const left = Array.isArray(saved.left) ? keys.filter((k) => (saved.left as unknown[]).includes(k)) : [];
  if (saved.orderBy === "custom" && Array.isArray(saved.placed)) {
    const placed = saved.placed.map((k) => (typeof k === "string" && have.has(k) ? k : null));
    if (placed.some((k) => k !== null)) return { orderBy: "custom", placed, left };
  }
  const orderBy = orders.includes(saved.orderBy as O) ? (saved.orderBy as O) : fallback;
  return { orderBy, placed: null, left };
}
