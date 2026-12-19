/** How the All battles window was left: its sort and filters (not the search text). Tested by scripts/test-battle-list-view.mjs. */
export type BattleSort = "newest" | "oldest" | "longest" | "turns";
export type BattlePart = "any" | "1" | "2";
export type BattleTri = "any" | "yes" | "no";
/** Battles that broke one of the run's checked rules, or kept them all. */
export type BattleRules = "any" | "broke" | "kept";
export interface BattleFilters<K extends string> {
  kinds: K[];
  flawless: boolean;
  pulse: BattleTri;
  part: BattlePart;
  /** Only battles this unit (by roster key) fought in; null for any. */
  unit: string | null;
  rules: BattleRules;
}
export interface BattleListView<K extends string> {
  sort: BattleSort;
  filters: BattleFilters<K>;
}

export const BATTLE_SORTS: readonly BattleSort[] = ["newest", "oldest", "longest", "turns"];
export const NO_BATTLE_FILTERS: BattleFilters<never> = { kinds: [], flawless: false, pulse: "any", part: "any", unit: null, rules: "any" };
export const DEFAULT_BATTLE_LIST_VIEW: BattleListView<never> = { sort: "newest", filters: NO_BATTLE_FILTERS };

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/**
 * Whether a battle passes the Unit and Rules filters. `unit` only counts while it is on the roster (`rosterKeys`), so
 * a kept unit who left doesn't empty the list; `broke` (battle id → broken rules) is null while the rules are read.
 */
export function passesUnitAndRules(
  f: { unit: string | null; rules: BattleRules },
  battle: { id: string; units: readonly { key: string }[] },
  rosterKeys: ReadonlySet<string>,
  broke: ReadonlyMap<string, unknown> | null,
): boolean {
  if (f.unit && rosterKeys.has(f.unit) && !battle.units.some((u) => u.key === f.unit)) return false;
  if (f.rules !== "any" && broke && broke.has(battle.id) !== (f.rules === "broke")) return false;
  return true;
}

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
      unit: typeof f.unit === "string" && f.unit && f.unit.length <= 200 ? f.unit : null,
      rules: oneOf<BattleRules>(f.rules, ["any", "broke", "kept"], "any"),
    },
  };
}
