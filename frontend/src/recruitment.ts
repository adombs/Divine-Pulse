/**
 * A run's recruitment: who joined the army and in which recorded battle they first fought for it, and, by house, who is
 * not in the army yet and whether the run's route still lets them join. Pure, so it is tested on its own
 * (scripts/test-recruitment.mjs); the Roster's Recruitment window shows it.
 *
 * A character is "recruitable" unless the route rules them out (filters.ts `routesOf`), and while the run has a house but
 * no Part II route yet, one some of its routes rule out "depends on route". The one deadline checked is the game's
 * plainest: a student of another house can only be recruited in Part I, so once the run has fought a Part II chapter,
 * one who never joined is "too late". Faculty, the church, the Ashen Wolves and characters tied to a route keep their
 * route status, since some of them join later on their own.
 */
import type { Battle, RunRoute, Unit } from "./api";
import { routesOf, ROUTE_IDS } from "./routeRules.ts";
import type { RouteId } from "./reference/supports";

export interface JoinedEntry {
  unit: Unit;
  /** The first finished battle it fought in for the army, when one was recorded. */
  battle: Battle | null;
  /** That battle's name ("" when none). */
  where: string;
}

export type RecruitStatus = "own-house" | "recruitable" | "depends" | "lost" | "too-late";

export interface Recruit {
  key: string;
  name: string;
  status: RecruitStatus;
}

export interface HouseGroup {
  house: string;
  people: Recruit[];
}

export interface Recruitment {
  joined: JoinedEntry[];
  /** Houses in the game's order, each with who isn't in the army yet; houses with nobody left are left out. */
  houses: HouseGroup[];
  /** The run's house, when its route names one. */
  house: string | null;
  /** The furthest story chapter the run has finished a battle in, or null when none is known. */
  chapter: number | null;
  /** Chapters of Part I still to come (0 once the run is in its last), or null once Part I is over or nothing is known. */
  partOneLeft: number | null;
}

/** The last chapter of Part I. */
export const LAST_PART_ONE_CHAPTER = 12;

/** The houses whose students can only be recruited in Part I. */
const STUDENT_HOUSES = new Set(["Black Eagles", "Blue Lions", "Golden Deer"]);

/** How the page names a battle (battle/scenarios.ts `battleName`), passed in to keep this pure. */
export type NameBattle = (battle: Battle) => { title: string };

/** A battle's story chapter (1 to 22), undefined for anything that isn't a story chapter; passed in to keep this pure. */
export type ChapterOf = (battle: Battle) => number | undefined;

/** A reference character, as much of it as this needs. */
export interface RecruitCharacter {
  key: string;
  name: string;
  house: string;
}

export const HOUSE_ORDER = ["Black Eagles", "Blue Lions", "Golden Deer", "Ashen Wolves", "Church of Seiros", "Knights of Seiros", "Other"];

const HOUSE_OF_ROUTE: Record<RunRoute, string> = {
  "black-eagles": "Black Eagles",
  cf: "Black Eagles",
  ss: "Black Eagles",
  "blue-lions": "Blue Lions",
  am: "Blue Lions",
  "golden-deer": "Golden Deer",
  vw: "Golden Deer",
};

/** The Part II routes a run can still end up on. */
function routesLeft(route: RunRoute | null): RouteId[] {
  switch (route) {
    case "black-eagles": return ["cf", "ss"];
    case "blue-lions": return ["am"];
    case "golden-deer": return ["vw"];
    case null: return ["cf", "ss", "am", "vw"];
    default: return [route];
  }
}

/** Never listed as someone to recruit: Byleth leads the army, and Rhea is only ever an ally. */
const NOT_RECRUITS = new Set(["byleth", "rhea"]);

/**
 * The run's recruitment. `units` is its roster, `characters` the reference's (empty while the game's files aren't
 * imported), and `charKey` gives a unit's Characters page key (portraits.ts `characterKeyOfUnit`).
 */
export function recruitment(
  units: readonly Unit[],
  battles: readonly Battle[],
  characters: readonly RecruitCharacter[],
  route: RunRoute | null,
  charKey: (u: Unit) => string | null,
  name: NameBattle,
  chapterOf: ChapterOf = () => undefined,
): Recruitment {
  const done = battles.filter((b) => b.ended_at && !b.active).sort((a, b) => a.started_at.localeCompare(b.started_at));
  const first = new Map<string, Battle>();
  for (const b of done) for (const u of b.units) if (!u.guest && !first.has(u.key)) first.set(u.key, b);

  const joined = units.map((unit): JoinedEntry => {
    const battle = first.get(unit.key) ?? null;
    return { unit, battle, where: battle ? name(battle).title : "" };
  }).sort((a, b) =>
    Number(!a.battle) - Number(!b.battle)
    || (a.battle?.started_at ?? "").localeCompare(b.battle?.started_at ?? "")
    || a.unit.name.localeCompare(b.unit.name));

  const chapters = done.map(chapterOf).filter((c): c is number => c !== undefined);
  const chapter = chapters.length ? Math.max(...chapters) : null;
  const pastPartOne = chapter !== null && chapter > LAST_PART_ONE_CHAPTER;
  const partOneLeft = chapter === null || pastPartOne ? null : LAST_PART_ONE_CHAPTER - chapter;

  const house = route ? HOUSE_OF_ROUTE[route] : null;
  const left = routesLeft(route);
  const have = new Set(units.map(charKey).filter((k): k is string => !!k));
  const groups = new Map<string, Recruit[]>();
  for (const c of characters) {
    if (!c.key || NOT_RECRUITS.has(c.key) || have.has(c.key)) continue;
    const can = routesOf(c.key);
    const open = left.filter((r) => can.includes(r));
    // Only a student who could be on every route is a plain recruit: the others are tied to a route (routeRules.ts).
    const plainStudent = STUDENT_HOUSES.has(c.house) && can.length === ROUTE_IDS.length;
    const status: RecruitStatus = !open.length ? "lost"
      : open.length < left.length ? "depends"
      : house && c.house === house ? "own-house"
      : pastPartOne && plainStudent ? "too-late"
      : "recruitable";
    groups.set(c.house, [...(groups.get(c.house) ?? []), { key: c.key, name: c.name, status }]);
  }
  const rank = (h: string) => { const i = HOUSE_ORDER.indexOf(h); return i < 0 ? HOUSE_ORDER.length : i; };
  const houses = [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([h, people]) => ({ house: h, people: people.sort((a, b) => a.name.localeCompare(b.name)) }));
  return { joined, houses, house, chapter, partOneLeft };
}

/** How the window words a status. */
export function statusLabel(s: RecruitStatus): string {
  switch (s) {
    case "own-house": return "Your house";
    case "recruitable": return "Recruitable";
    case "depends": return "Depends on route";
    case "lost": return "Not on this route";
    case "too-late": return "Too late";
  }
}

/** What the window says about the Part I deadline, or "" when there is nothing to say. */
export function deadlineNote(r: Pick<Recruitment, "chapter" | "partOneLeft">): string {
  const until = `Students of other houses can be recruited until the end of Part I (Chapter ${LAST_PART_ONE_CHAPTER})`;
  if (r.chapter === null) return `${until}.`;
  if (r.partOneLeft === null) return "Part I is over: students of other houses who didn't join can't be recruited now.";
  return `${until}; the run's furthest battle is ${r.chapter === 0 ? "the prologue" : `in Chapter ${r.chapter}`}.`;
}

/** Where a unit joined, in a line. */
export function joinedLine(e: JoinedEntry): string {
  return e.battle ? `First fought in ${e.where || "a battle"}` : "Not in a recorded battle yet";
}
