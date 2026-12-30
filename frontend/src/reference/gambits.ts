import { canonical } from "../fuzzy.ts";
import type { Battalion, Gambit } from "./types.ts";

/** One gambit as the Archive's Gambits tab lists it, with every battalion that carries it. */
export interface GambitEntry {
  /** Its route id: the gambit's name, or for a second version of a name, the name and its first battalion. */
  key: string;
  gambit: Gambit;
  battalions: Battalion[];
  /** How many versions share this name (1 when every battalion's copy agrees). */
  versions: number;
}

/** Not one of the game's unused entries ("Spare", "Character exclusive spare 6"), whose description is a dash or their own name. */
export const isPlayable = (b: Pick<Battalion, "name" | "description">) => b.description !== "-" && b.description !== b.name;

/** What makes two copies of a gambit the same: everything but the game's ID, which can differ per battalion. */
const sameness = (g: Gambit) =>
  JSON.stringify([g.description, g.icon ?? null, g.uses ?? null, g.might ?? null, g.hit ?? null, g.range ?? null, g.area ?? null]);

/** Each gambit once, in the order battalions first carry it. Copies of a name whose fields differ stay apart, so
 * nothing is merged wrongly; battalions with no gambit, and the game's unused
 * entries, are left out. */
export function gambitsFrom(battalions: readonly Battalion[]): GambitEntry[] {
  const byName = new Map<string, { same: string; entry: GambitEntry }[]>();
  const result: GambitEntry[] = [];
  for (const b of battalions) {
    const g = b.gambit;
    if (!g?.name || !isPlayable(b)) continue;
    const versions = byName.get(g.name) ?? [];
    const same = sameness(g);
    const found = versions.find((v) => v.same === same);
    if (found) { found.entry.battalions.push(b); continue; }
    const entry: GambitEntry = { key: versions.length ? `${g.name} (${b.name})` : g.name, gambit: g, battalions: [b], versions: 0 };
    versions.push({ same, entry });
    byName.set(g.name, versions);
    result.push(entry);
  }
  for (const versions of byName.values()) for (const v of versions) v.entry.versions = versions.length;
  return result;
}

const built = new WeakMap<readonly Battalion[], GambitEntry[]>();
/** `gambitsFrom`, worked out once per import: every gambit link on a page asks for it. */
export function gambitsOf(battalions: readonly Battalion[]): GambitEntry[] {
  let entries = built.get(battalions);
  if (!entries) built.set(battalions, (entries = gambitsFrom(battalions)));
  return entries;
}

/** The entry a gambit name opens: the version `preferred` (the battalion the unit has) carries, else the first.
 * Null when no battalion carries a gambit of that name. */
export function gambitEntryFor(entries: readonly GambitEntry[], name: string, preferred?: string | null): GambitEntry | null {
  const known = canonical(name, entries.map((e) => e.gambit.name));
  if (!known) return null;
  const named = entries.filter((e) => e.gambit.name === known);
  return named.find((e) => e.battalions.some((b) => b.name === preferred)) ?? named[0];
}
