/**
 * The Supports page's rules, with nothing but data in and answers out (no React, no JSON imports), so tests can load
 * them on their own: the ranks, the routes, which routes a pair is locked to, paired endings, the Linked Attack pairs
 * that add Attack, how a pair is listed by partner, and the one short note a row shows.
 */

export const SUPPORT_RANKS = ["C", "C+", "B", "B+", "A", "A+", "S"] as const;
export type SupportRank = (typeof SUPPORT_RANKS)[number];

export interface SupportPair {
  /** Names as the wiki writes them; Byleth is "Byleth (M)" / "Byleth (F)". */
  a: string;
  b: string;
  ranks: SupportRank[];
  /** The game's character IDs, which the run's support points go by; none without an import. */
  ids?: [number, number];
  /** When each rank can be unlocked, e.g. "Available in Part II". */
  avail: Partial<Record<SupportRank, string>>;
  /** Route locks, DLC, rewards. */
  notes: string[];
}

export const ROUTES = [
  { id: "cf", name: "Crimson Flower", house: "Black Eagles" },
  { id: "ss", name: "Silver Snow", house: "Black Eagles" },
  { id: "am", name: "Azure Moon", house: "Blue Lions" },
  { id: "vw", name: "Verdant Wind", house: "Golden Deer" },
] as const;
export type RouteId = (typeof ROUTES)[number]["id"];

/** Routes a pair can be raised on, from its notes; null = any route. */
export function pairRoutes(p: SupportPair): RouteId[] | null {
  const text = p.notes.join(" ");
  if (/only[^.]*Crimson Flower/i.test(text)) return ["cf"];
  if (/only[^.]*Azure Moon/i.test(text)) return ["am"];
  if (/only[^.]*Verdant Wind/i.test(text)) return ["vw"];
  if (/Cannot be supported on Crimson Flower/i.test(text)) return ["ss", "am", "vw"];
  return null;
}

/** Pairs who stop at A and have no paired ending: neither character's page on the Fire Emblem Wiki lists one. */
const NO_ENDING = new Set(["alois|bernadetta", "alois|manuela", "alois|shamir", "cyril|seteth", "flayn|manuela"]);

/**
 * The support rank a pair's paired ending takes: S with Byleth, and A between two others, whether or not they go on to
 * A+ (Fire Emblem Wiki, "Multiple endings" and each character's Endings). Null for a pair without one.
 */
export function endingRank(p: SupportPair): "S" | "A" | null {
  if (p.ranks.includes("S")) return "S";
  if (!p.ranks.includes("A") || isByleth(p.a) || isByleth(p.b)) return null;
  return NO_ENDING.has([p.a, p.b].map(pairCharKey).sort().join("|")) ? null : "A";
}

/** The pair can end with a paired ending. */
export const hasEnding = (p: SupportPair): boolean => endingRank(p) !== null;

/**
 * Support mechanics (Fire Emblem Wiki, "Support" → Three Houses). Kept here rather than scraped: they are
 * a handful of fixed numbers.
 */
export const RULES = {
  /** Pairs whose Linked Attacks also add Attack (others give Hit and Avoid only). */
  attackPairs: [
    ["Byleth", "Edelgard"],
    ["Byleth", "Dimitri"],
    ["Byleth", "Claude"],
    ["Byleth", "Flayn"],
    ["Byleth", "Yuri"],
    ["Edelgard", "Hubert"],
    ["Dimitri", "Dedue"],
    ["Claude", "Hilda"],
    ["Ferdinand", "Lorenz"],
    ["Dorothea", "Manuela"],
    ["Felix", "Sylvain"],
    ["Felix", "Ingrid"],
    ["Sylvain", "Ingrid"],
    ["Mercedes", "Annette"],
    ["Annette", "Gilbert"],
    ["Raphael", "Ignatz"],
    ["Leonie", "Alois"],
    ["Seteth", "Flayn"],
    ["Catherine", "Shamir"],
    ["Mercedes", "Jeritza"],
    ["Hilda", "Balthus"],
  ],
};

export const isByleth = (n: string) => n.startsWith("Byleth");
export const sameBase = (a: string, b: string) => a === b || (isByleth(a) && isByleth(b));
/** The Characters page key of a name in the support data ("Hilda" → "hilda", "Byleth (F)" → "byleth"). */
export const pairCharKey = (name: string) => (isByleth(name) ? "byleth" : name.toLowerCase());

/** One person's pairs (by Characters page key) keyed by the partner's Characters page key, for one Byleth. */
export function pairsByPartner(pairs: SupportPair[], charKey: string, byleth: "M" | "F"): Map<string, SupportPair> {
  const m = new Map<string, SupportPair>();
  for (const p of pairs) {
    if ([p.a, p.b].some((n) => isByleth(n) && n !== `Byleth (${byleth})`)) continue;
    const [a, b] = [pairCharKey(p.a), pairCharKey(p.b)];
    if (a === charKey) m.set(b, p);
    else if (b === charKey) m.set(a, p);
  }
  return m;
}

export function attackPair(a: string, b: string): boolean {
  const base = (n: string) => (isByleth(n) ? "Byleth" : n);
  return RULES.attackPairs.some(([x, y]) => (x === base(a) && y === base(b)) || (x === base(b) && y === base(a)));
}

/** The one short note worth showing in a row: a route lock, DLC or a chapter lock. */
export function shortNote(p: SupportPair): { text: string; title: string; kind: string } | null {
  const routes = pairRoutes(p);
  if (routes) {
    const abbr = (id: RouteId) => ({ cf: "CF", ss: "SS", am: "AM", vw: "VW" })[id];
    const name = (id: RouteId) => ROUTES.find((r) => r.id === id)!.name;
    const missing = ROUTES.find((r) => !routes.includes(r.id));
    return routes.length === 1
      ? { text: `${abbr(routes[0])} only`, title: `${name(routes[0])} only`, kind: "route" }
      : { text: `Not ${abbr(missing!.id)}`, title: `Not on ${missing!.name}`, kind: "route" };
  }
  if (p.notes.some((n) => /downloadable/i.test(n))) return { text: "DLC", title: "Needs the downloadable content", kind: "dlc" };
  if (p.notes.some((n) => /S-Supported/i.test(n))) return { text: "S only", title: "Only if Byleth has not S-Supported someone", kind: "lock" };
  if (p.notes.some((n) => /Chapter/i.test(n))) return { text: "Locked", title: "Chapter lock: see the notes", kind: "lock" };
  return null;
}
