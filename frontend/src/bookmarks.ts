/** Bookmarked moments of recorded battles (#342): a row of the log, kept with the battle. Pure. */
import type { Battle, BattleBookmark } from "./api";

/** The most a battle keeps (the backend's MAX_BOOKMARKS). */
export const MAX_BOOKMARKS = 100;
export const LABEL_MAX = 80;

/** The list with this row bookmarked, or no longer bookmarked when it was; in time order. */
export function toggleBookmark(list: readonly BattleBookmark[], row: { key: string; t: number }): BattleBookmark[] {
  if (list.some((b) => b.key === row.key)) return list.filter((b) => b.key !== row.key);
  if (list.length >= MAX_BOOKMARKS) return [...list];
  return [...list, { key: row.key, t: Math.max(0, row.t), label: "" }].sort((a, b) => a.t - b.t);
}

/** The list with a removed bookmark back, label and all, in time order (#372); unchanged when it is there again or the
 * list is full. */
export function putBackBookmark(list: readonly BattleBookmark[], bookmark: BattleBookmark): BattleBookmark[] {
  if (list.some((b) => b.key === bookmark.key) || list.length >= MAX_BOOKMARKS) return [...list];
  return [...list, bookmark].sort((a, b) => a.t - b.t);
}

/** The list with one bookmark's label changed: spaces tidied, cut to LABEL_MAX. */
export function relabel(list: readonly BattleBookmark[], key: string, label: string): BattleBookmark[] {
  const clean = label.split(/\s+/).filter(Boolean).join(" ").slice(0, LABEL_MAX);
  return list.map((b) => (b.key === key ? { ...b, label: clean } : b));
}

export interface BookmarkEntry {
  battle: Battle;
  bookmark: BattleBookmark;
  /** The log row's text, or null when the battle's log no longer has the row (it is shown but can't be opened). */
  text: string | null;
  turn: number | null;
}

/** Every bookmark of the run's recorded battles, battle by battle in the order they were fought, each with its row. */
export function bookmarkEntries<R extends { key: string; text: string; turn: number | null }>(
  battles: readonly Battle[],
  rowsOf: (battle: Battle) => readonly R[],
): BookmarkEntry[] {
  const out: BookmarkEntry[] = [];
  const fought = battles.filter((b) => !b.active && b.bookmarks?.length).sort((a, b) => a.started_at.localeCompare(b.started_at));
  for (const battle of fought) {
    const rows = new Map(rowsOf(battle).map((r) => [r.key, r]));
    for (const bookmark of battle.bookmarks ?? []) {
      const row = rows.get(bookmark.key);
      out.push({ battle, bookmark, text: row?.text ?? null, turn: row?.turn ?? null });
    }
  }
  return out;
}

/** The bookmarks last saved for each battle this session: an opened recording is kept while its page is left and
 * come back to, so it would otherwise show the stars it had when it was loaded. */
const saved = new Map<string, BattleBookmark[]>();
export function rememberBookmarks(battleId: string, list: BattleBookmark[]): void {
  saved.set(battleId, list);
}
export function currentBookmarks(battle: Pick<Battle, "id" | "bookmarks">): BattleBookmark[] {
  return saved.get(battle.id) ?? battle.bookmarks ?? [];
}
