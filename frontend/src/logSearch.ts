/**
 * Search a run's battle logs (History → Search battle logs): every row of every recorded battle's log whose text, item
 * or kind matches all the words typed, in the order the battles were fought. Each word must start a word of the row
 * ("lev" finds "level", "eft" doesn't find "left"), so a unit's name, an item or an event kind ("divine pulse", "level up",
 * "joined") all work. The rows come from `itemsOf` (the battle's chronicle on the page), so a hit's key is the row the
 * Battle page's log and replay know. A battle's note (the player's own words about it) is searched too, ahead of its
 * rows. Pure; tested by scripts/test-log-search.mjs.
 */
import type { Battle } from "./api";
import type { Item } from "./components/battle/model";
import { normalize } from "./fuzzy.ts";

export interface LogHit {
  battle: Battle;
  /** The row's key in the battle's chronicle, for the Battle page to open the replay at. */
  key: string;
  turn: number | null;
  /** Seconds into the battle. */
  t: number;
  kind: string;
  text: string;
  /** Undone by a Divine Pulse. */
  undone: boolean;
  /** The battle's note matched, not a row of its log. */
  note?: boolean;
}

export interface LogSearchResult {
  hits: LogHit[];
  /** Every match, of which `hits` holds the first `limit`. */
  total: number;
}

/** Shorter queries match nearly every row: no search until at least this many letters. */
export const MIN_QUERY = 2;
/** Hits shown at first; "Show more" adds this many again. */
export const PAGE_SIZE = 50;

/** Words a row's kind is also found by. */
const KIND_WORDS: Record<string, string> = {
  level_up: "level up", stat_up: "stat up", divine_pulse: "divine pulse", pulse: "divine pulse", joined: "joined",
  left: "left", fell: "fell", defeat: "defeated", heal: "heal", item: "item", spell: "staff", art: "combat art",
  rally: "rally", gambit: "gambit", start: "battle start", end: "battle end",
};

/** The query's words, or none when it is too short to search. */
export function queryWords(query: string): string[] {
  const q = normalize(query);
  return q.length < MIN_QUERY ? [] : q.split(" ");
}

export function rowMatches(item: Item, words: readonly string[]): boolean {
  if (!words.length || item.heading) return false;
  const hay = ` ${normalize(`${item.text} ${item.detail ?? ""} ${KIND_WORDS[item.kind] ?? ""}`)}`;
  return words.every((w) => hay.includes(` ${w}`));
}

export function searchLogs(battles: readonly Battle[], query: string, itemsOf: (battle: Battle) => readonly Item[], limit = PAGE_SIZE): LogSearchResult {
  const words = queryWords(query);
  const hits: LogHit[] = [];
  let total = 0;
  if (!words.length) return { hits, total };
  const fought = [...battles].sort((a, b) => a.started_at.localeCompare(b.started_at));
  for (const battle of fought) {
    if (battle.note && words.every((w) => ` ${normalize(battle.note!)}`.includes(` ${w}`))) {
      total += 1;
      if (hits.length < limit) hits.push({ battle, key: "", turn: null, t: 0, kind: "note", text: battle.note, undone: false, note: true });
    }
    for (const item of itemsOf(battle)) {
      if (!rowMatches(item, words)) continue;
      total += 1;
      if (hits.length < limit) {
        hits.push({ battle, key: item.key, turn: item.turn, t: item.t, kind: item.kind, text: item.text, undone: item.undoneBy != null });
      }
    }
  }
  return { hits, total };
}

/**
 * The replay beat a log row opens at: its own, or for a row with none (a level-up, a unit joining: the tracker's events
 * have no place in the game's history) the beat of the last row before it that has one, the action it came from.
 * `rows` are a chronicle's items, in order. Null: the row isn't there, or nothing before it can be replayed.
 */
export function rowBeat(rows: readonly Pick<Item, "key" | "beat" | "beats">[], key: string): number | null {
  const at = rows.findIndex((r) => r.key === key);
  for (let i = at; i >= 0; i--) {
    const beat = rows[i].beats?.[0] ?? rows[i].beat;
    if (beat != null) return beat;
  }
  return null;
}
