/** How the All battles window was left: its sort and filters (not the search text). Tested by scripts/test-battle-list-view.mjs. */
export type BattleSort = "newest" | "oldest" | "longest" | "turns";
export type BattlePart = "any" | "1" | "2";
export type BattleTri = "any" | "yes" | "no";
export interface BattleFilters<K extends string> {
  kinds: K[];
  flawless: boolean;
  pulse: BattleTri;
  part: BattlePart;
}
export interface BattleListView<K extends string> {
  sort: BattleSort;
  filters: BattleFilters<K>;
}

export const BATTLE_SORTS: readonly BattleSort[] = ["newest", "oldest", "longest", "turns"];
export const NO_BATTLE_FILTERS: BattleFilters<never> = { kinds: [], flawless: false, pulse: "any", part: "any" };
export const DEFAULT_BATTLE_LIST_VIEW: BattleListView<never> = { sort: "newest", filters: NO_BATTLE_FILTERS };

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/** The saved view, each part falling back to the default when it is missing or no longer exists. `kinds`: the battle kinds there are. */
export function readBattleListView<K extends string>(raw: string | null, kinds: readonly K[]): BattleListView<K> {
  let saved: { sort?: unknown; filters?: Record<string, unknown> } | null = null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    /* not ours: the defaults */
  }
  if (!saved || typeof saved !== "object") return DEFAULT_BATTLE_LIST_VIEW;
  const f = saved.filters && typeof saved.filters === "object" ? saved.filters : {};
  const savedKinds = Array.isArray(f.kinds) ? f.kinds : [];
  return {
    sort: oneOf(saved.sort, BATTLE_SORTS, "newest"),
    filters: {
      kinds: kinds.filter((k) => savedKinds.includes(k)),
      flawless: f.flawless === true,
      pulse: oneOf<BattleTri>(f.pulse, ["any", "yes", "no"], "any"),
      part: oneOf<BattlePart>(f.part, ["any", "1", "2"], "any"),
    },
  };
}
