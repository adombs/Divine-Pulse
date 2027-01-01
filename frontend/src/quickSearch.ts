/** What the quick search (components/QuickSearch.tsx) can jump to, and which of it a query finds. */
import { normalize, searchMatches } from "./fuzzy.ts";
import { isStoryClass } from "./reference/links.ts";
import { gambitsOf } from "./reference/gambits.ts";
import type { ReferenceData } from "./reference/types";
import { toHash, type Route } from "./routes.ts";
import { ROSTER_WINDOWS, type RosterWindow } from "./rosterWindows.ts";
import { SETTINGS_SECTIONS } from "./settingsSections.ts";

export interface SearchEntry {
  /** What it is, as the results show it ("Class", "Page"). */
  kind: string;
  name: string;
  /** Another name it is also found by (a character's full name). */
  also?: string;
  /** Words it is also found by, from their first letters only (what a Settings section holds). */
  words?: string;
  /** A second, muted line (a battle's turns and date). */
  detail?: string;
  route: Route;
}

/** A recorded battle as the search lists it: named as History names it, newest first. */
export interface SearchBattle {
  id: string;
  title: string;
  detail: string;
}

export interface SearchSources {
  /** The pages that can be opened now. */
  pages: { id: Route["page"]; label: string }[];
  /** The loaded run's Roster (empty with none loaded). Its windows are found while it has units. */
  units: { key: string; name: string; full_name?: string | null }[];
  data: ReferenceData | null;
  /** The "Story classes" spoiler: off, they stay unfindable, as in the Archive. */
  storyClasses: boolean;
  /** The loaded run's finished battles (none with no run loaded, or before they are read). */
  battles?: SearchBattle[];
  /** Every run, found while the Runs page can be opened. */
  runs?: { id: string; name: string }[];
  /** The Roster windows the loaded run's game offers (all when not given). */
  windows?: readonly RosterWindow[];
  /** The achievements History lists (none before the run has a finished battle). */
  achievements?: readonly { id: string; title: string; goal: string }[];
}

/** The Archive's lists, found by name ("gambits"). */
const ARCHIVE_LISTS = [
  ["characters", "Characters"], ["crests", "Crests"], ["battalions", "Battalions"], ["gambits", "Gambits"], ["classes", "Classes"],
  ["arts", "Combat Arts"], ["abilities", "Abilities"], ["magic", "Magic"], ["weapons", "Weapons"], ["items", "Items"],
] as const;

export function searchEntries({ pages, units, data, storyClasses, battles = [], runs = [], windows, achievements = [] }: SearchSources): SearchEntry[] {
  const open = new Set(pages.map((p) => p.id));
  const entries: SearchEntry[] = [
    ...pages.map((p) => ({ kind: "Page", name: p.label, route: { page: p.id } })),
    ...units.map((u) => ({ kind: "Roster", name: u.name, also: u.full_name ?? undefined, route: { page: "roster" as const, id: u.key } })),
    ...(units.length ? ROSTER_WINDOWS.filter((w) => !windows || windows.includes(w.id)).map((w) => ({ kind: "Roster window", name: w.label, route: { page: "roster" as const, tab: w.id } })) : []),
    // Found by the settings they hold too: "text size" finds Appearance.
    ...(open.has("settings") ? SETTINGS_SECTIONS.map((s) => ({ kind: "Settings", name: s.label, words: `${s.blurb} ${s.holds}`, detail: s.blurb, route: { page: "settings" as const, tab: s.id } })) : []),
    ...(open.has("runs") ? runs.map((r) => ({ kind: "Run", name: r.name, route: { page: "runs" as const, id: r.id } })) : []),
  ];
  // Last, so a tie goes to the rest: every chapter's name starts with "Chapter".
  const recorded: SearchEntry[] = battles.map((b) => ({ kind: "Battle", name: b.title, detail: b.detail, route: { page: "battle", id: b.id } }));
  // Found by what they ask for too: "level 20" finds Seasoned.
  if (open.has("history")) recorded.push(...achievements.map((a): SearchEntry => ({ kind: "Achievement", name: a.title, words: a.goal, detail: a.goal, route: { page: "history", tab: "achievements", id: a.id } })));
  if (!data) return [...entries, ...recorded];
  const entry = (kind: string, name: string, tab: string, by: "id" | "q", id: string = name): SearchEntry =>
    ({ kind, name, route: { page: "archive", tab, [by]: id } });
  entries.push(
    ...data.characters.map((c) => ({ ...entry("Character", c.name, "characters", "id", c.key), also: c.full_name })),
    ...data.classes.filter((c) => storyClasses || !isStoryClass(c.name)).map((c) => entry("Class", c.name, "classes", "id")),
    ...(open.has("archive") ? [{ kind: "Archive", name: "Compare classes", words: "classes side by side", route: { page: "archive" as const, tab: "classes", q: "compare" } }] : []),
    ...(open.has("archive") ? ARCHIVE_LISTS.map(([tab, name]) => ({ kind: "Archive", name, route: { page: "archive" as const, tab } })) : []),
    ...data.crests.map((c) => entry("Crest", c.name, "crests", "id")),
    ...(data.battalions ?? []).map((b) => entry("Battalion", b.name, "battalions", "id")),
    ...gambitsOf(data.battalions ?? []).map((g) => entry("Gambit", g.gambit.name, "gambits", "id", g.key)),
    ...data.combat_arts.map((a) => entry("Combat art", a.name, "arts", "q")),
    // As the Abilities tab: unused entries are left out.
    ...data.abilities.filter((a) => !/^on hold$/i.test(a.description)).map((a) => entry("Ability", a.name, "abilities", "q")),
    ...data.magic.map((m) => entry("Magic", m.name, "magic", "q")),
    ...data.items.map((i) => (i.kind === "Weapon" ? entry("Weapon", i.name, "weapons", "q") : entry("Item", i.name, "items", "q"))),
  );
  entries.push(...recorded);
  // An art several weapons have, or an item listed twice, is one result.
  const seen = new Set<string>();
  return entries.filter((e) => {
    const key = `${e.kind}\n${e.name}\n${e.route.id ?? ""}`;
    if (!e.name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The run's finished battles as search entries, newest first: `name` names one as History does, and the detail line
 * gives its turns and date. Unfinished and live battles are left out, as History lists them apart.
 */
export function searchBattles(
  battles: readonly { id: string; started_at: string; ended_at: string | null; active?: boolean; turn: number | null }[],
  name: (id: string) => string,
  locale?: string,
): SearchBattle[] {
  return battles
    .filter((b) => b.ended_at && !b.active)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .map((b) => {
      const date = new Date(b.started_at).toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
      const turns = b.turn === null ? "" : `${b.turn} ${b.turn === 1 ? "turn" : "turns"} · `;
      return { id: b.id, title: name(b.id), detail: `${turns}${date}` };
    });
}

/** How well an entry answers the query: lower is better; null when it doesn't. */
function rank(query: string, e: SearchEntry): number | null {
  const n = normalize(e.name);
  if (n === query) return 0;
  if (n.startsWith(query)) return 1;
  if (n.includes(` ${query}`)) return 2;
  if (n.includes(query)) return 3;
  const terms = query.split(" ");
  const words = normalize(e.words ?? "");
  if (words && ` ${words}`.includes(` ${query}`)) return 4;
  const all = normalize(`${e.name} ${e.also ?? ""}`);
  if (terms.every((t) => all.includes(t) || ` ${words}`.includes(` ${t}`))) return 5;
  return searchMatches(query, e.name, e.also) ? SIMILAR : null;
}
/** Only close to the query (a typo), without its letters. */
const SIMILAR = 6;

/** How many recent picks the search keeps and lists. */
export const RECENT_LIMIT = 5;

/** What a recent pick is kept as: the kind and where it leads. */
export function entryId(entry: SearchEntry): string {
  return `${entry.kind} ${toHash(entry.route)}`;
}

/** The recent picks after picking `entry`: it comes first, once, and the oldest beyond the limit go. */
export function rememberPick(recent: string[], entry: SearchEntry): string[] {
  const id = entryId(entry);
  return [id, ...recent.filter((r) => r !== id)].slice(0, RECENT_LIMIT);
}

/**
 * The entries a query finds, best first; entries that rank alike keep their order. With no query, the recent picks
 * that can still be found (a unit no longer on the Roster, or a class hidden again, is left out), then the pages.
 */
export function findEntries(entries: SearchEntry[], query: string, limit = 30, recent: string[] = []): SearchEntry[] {
  const q = normalize(query);
  if (!q) {
    const byId = new Map(entries.map((e) => [entryId(e), e]));
    const picked = recent.slice(0, RECENT_LIMIT).flatMap((id) => byId.get(id) ?? []);
    return [...picked, ...entries.filter((e) => e.kind === "Page" && !picked.includes(e))];
  }
  const ranked = entries.flatMap((e) => {
    const at = rank(q, e);
    return at === null ? [] : [{ e, at }];
  }).sort((a, b) => a.at - b.at);
  // Look-alikes help with a typo; beside real matches they are noise ("stride" isn't "strike").
  const exact = ranked.some((r) => r.at < SIMILAR);
  return ranked.filter((r) => !exact || r.at < SIMILAR).slice(0, limit).map(({ e }) => e);
}
