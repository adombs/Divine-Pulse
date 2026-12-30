/** Undo for one-click removals (#372): put an entry back where it was, unless it is already back. Pure. */

/** The list with `item` back at `index` (or at the end, if the list got shorter); unchanged when it holds it again. */
export function putBack<T>(list: readonly T[], item: T, index: number, same: (a: T, b: T) => boolean = Object.is): T[] {
  if (list.some((x) => same(x, item))) return [...list];
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** The record with `key` set to `value` again, at its old place among the keys; unchanged when the key has a value. */
export function putBackKey<V>(record: Readonly<Partial<Record<string, V>>>, key: string, value: V, index: number): Partial<Record<string, V>> {
  if (record[key] !== undefined) return { ...record };
  const entries = Object.entries(record).filter(([, v]) => v !== undefined);
  const at = Math.max(0, Math.min(index, entries.length));
  return Object.fromEntries([...entries.slice(0, at), [key, value], ...entries.slice(at)]);
}
