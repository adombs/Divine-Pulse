/**
 * Following one unit through a battle's log: only the rows it took part in (as the one acting or the one acted on),
 * with the turn and phase headings that have such a row under them. Pure, so it is tested on its own
 * (scripts/test-log-search.mjs); the Overview's log (LogTab.tsx) uses it.
 */
import type { Item, Who } from "./model";

/** The rows `id` took part in, and the headings over them; every row when `id` is null. */
export function unitRows(items: readonly Item[], id: string | null): Item[] {
  if (!id) return [...items];
  const out: Item[] = [];
  let heading: Item | null = null;
  for (const item of items) {
    if (item.heading) {
      heading = item;
      continue;
    }
    if (item.actor !== id && item.target !== id) continue;
    if (heading) {
      out.push(heading);
      heading = null;
    }
    out.push(item);
  }
  return out;
}

export interface LogPerson {
  id: string;
  name: string;
  army: boolean;
}

/**
 * Everyone who appears in the log's rows, to pick from: the army first, then the others, each by name. Only who the
 * rows name, so an enemy still in the fog of war, never logged, isn't offered.
 */
export function logPeople(items: readonly Item[], people: ReadonlyMap<string, Who>): LogPerson[] {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.heading) continue;
    if (item.actor) ids.add(item.actor);
    if (item.target) ids.add(item.target);
  }
  const list = [...ids]
    .flatMap((id) => {
      const who = people.get(id);
      return who ? [{ id, name: who.name, army: who.army }] : [];
    })
    .sort((a, b) => Number(b.army) - Number(a.army) || a.name.localeCompare(b.name) || order(a.id) - order(b.id) || a.id.localeCompare(b.id));
  // Several others with one name ("Church Soldier") are numbered in the game's order, so each can be told apart.
  const count = new Map<string, number>();
  for (const p of list) count.set(`${p.army}:${p.name}`, (count.get(`${p.army}:${p.name}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  return list.map((p) => {
    const key = `${p.army}:${p.name}`;
    if ((count.get(key) ?? 0) < 2) return p;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return { ...p, name: `${p.name} ${n}` };
  });
}

/** An enemy's slot ("e:12" → 12), for the game's order; 0 for anyone else. */
const order = (id: string) => (id.startsWith("e:") ? Number(id.slice(2)) || 0 : 0);
