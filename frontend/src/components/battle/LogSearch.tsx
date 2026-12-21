/**
 * History's Search battle logs (logSearch.ts): one box that finds every matching row in the run's recorded battles (a
 * unit, an item, "divine pulse", "level up"...). Each result names the battle, its date, the turn and the row, and
 * opens that battle's Overview with the replay and log at that moment. A battle's log is worked out only once a search
 * needs it.
 */
import "./log-search.css";
import { useDeferredValue, useMemo, useState } from "react";
import type { Battle } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { MIN_QUERY, PAGE_SIZE, queryWords, searchLogs } from "../../logSearch";
import { clock } from "../../format";
import { useNav } from "../../nav";
import { Section } from "../layout";
import type { Item } from "./model";
import { chronicle } from "./chronicle";
import { battleName } from "./scenarios";

/** Each battle's chronicle rows, kept while the battle object is. */
const rowsCache = new WeakMap<Battle, readonly Item[]>();
export function rowsOf(battle: Battle): readonly Item[] {
  let rows = rowsCache.get(battle);
  if (!rows) {
    try { rows = chronicle(battle).items; } catch { rows = []; }
    rowsCache.set(battle, rows);
  }
  return rows;
}

export function LogSearchSection({ battles }: { battles: readonly Battle[] }) {
  const nav = useNav();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const typed = useDeferredValue(query);
  const recorded = useMemo(() => battles.filter((b) => !b.active), [battles]);
  const result = useMemo(() => searchLogs(recorded, typed, rowsOf, limit), [recorded, typed, limit]);
  if (!recorded.length) return null;
  const searching = queryWords(typed).length > 0;
  return (
    <Section title="Search battle logs" icon={CONCEPT_ICON.search}>
      <div className="log-search">
        <input
          type="search"
          className="log-search-input"
          value={query}
          placeholder="A unit, an item, divine pulse, level up…"
          aria-label="Search this run's battle logs"
          onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }}
        />
        <p className="muted small log-search-count" role="status">
          {!searching
            ? `Type at least ${MIN_QUERY} letters to search ${recorded.length === 1 ? "the recorded battle" : `all ${recorded.length} recorded battles`}.`
            : result.total === 0
              ? "Nothing in this run's logs matches."
              : `${result.total} ${result.total === 1 ? "match" : "matches"}${result.total > result.hits.length ? `, showing the first ${result.hits.length}` : ""}.`}
        </p>
        {result.hits.length > 0 && (
          <ol className="log-search-hits">
            {result.hits.map((hit) => (
              <li key={`${hit.battle.id}:${hit.key}`}>
                <button
                  type="button"
                  className="link-btn log-search-hit"
                  title={hit.note ? "Open the battle" : "Open the battle's replay at this moment"}
                  onClick={() => nav.go(hit.note ? { page: "battle", id: hit.battle.id } : { page: "battle", id: hit.battle.id, moment: hit.key })}
                >
                  <span className="log-search-where">
                    <b>{battleName(hit.battle).title}</b>
                    <span className="muted small">{new Date(hit.battle.started_at).toLocaleDateString()} · {hit.note ? "Your note" : `${hit.turn !== null ? `Turn ${hit.turn}` : "Before turn 1"} · ${clock(hit.t)}`}</span>
                  </span>
                  <span className="log-search-text">{hit.text}{hit.undone && <span className="muted small"> (undone by Divine Pulse)</span>}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {result.total > result.hits.length && (
          <button type="button" className="btn small" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show more</button>
        )}
      </div>
    </Section>
  );
}
