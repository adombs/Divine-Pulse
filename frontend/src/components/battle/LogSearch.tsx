/**
 * History's Search Logs window (logSearch.ts): one box that finds every matching row in the run's recorded battles (a
 * unit, an item, "divine pulse", "level up"...), battle by battle. A row opens its battle's Overview with the replay and
 * log at that moment, and Back returns to the search (its words are in the page's address, `?q=`). A battle's log is
 * worked out only once a search needs it.
 */
import "./log-search.css";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Battle } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { MIN_QUERY, PAGE_SIZE, queryWords, searchLogs, type LogHit } from "../../logSearch";
import { clock, plural } from "../../format";
import { SearchBox } from "../common";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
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

/** A battle's heading over its rows, here and in Bookmarks. */
export function MomentsHeading({ battle }: { battle: Battle }) {
  return (
    <h3 className="moments-battle">
      {battleName(battle).title} <time dateTime={battle.started_at}>{new Date(battle.started_at).toLocaleDateString()}</time>
    </h3>
  );
}

/** When a row happened, in two columns. */
export function MomentWhen({ turn, t }: { turn: number | null; t: number }) {
  return (
    <>
      <span className="moment-turn">{turn !== null ? `Turn ${turn}` : "Start"}</span>
      <span className="moment-time">{clock(t)}</span>
    </>
  );
}

/** Neighbouring entries of the same battle, together. */
export function byBattle<T extends { battle: Battle }>(list: readonly T[]): [Battle, T[]][] {
  const out: [Battle, T[]][] = [];
  for (const x of list) {
    const last = out[out.length - 1];
    if (last && last[0].id === x.battle.id) last[1].push(x);
    else out.push([x.battle, [x]]);
  }
  return out;
}

interface Props {
  battles: readonly Battle[];
  open: boolean;
  /** The words it opens with. */
  initial: string;
  onClose: () => void;
  onOpen: (hit: LogHit, query: string) => void;
}

export function LogSearchWindow({ battles, open, initial, onClose, onOpen }: Props) {
  return (
    <Modal open={open} onClose={onClose} title="Search Logs" icon={<Icon name={CONCEPT_ICON.search} />} wide>
      <LogSearch battles={battles} initial={initial} onOpen={onOpen} />
    </Modal>
  );
}

function LogSearch({ battles, initial, onOpen }: Pick<Props, "battles" | "initial" | "onOpen">) {
  const [query, setQuery] = useState(initial);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const typed = useDeferredValue(query);
  const recorded = useMemo(() => battles.filter((b) => !b.active), [battles]);
  const result = useMemo(() => searchLogs(recorded, typed, rowsOf, limit), [recorded, typed, limit]);
  const searching = queryWords(typed).length > 0;
  const bar = useRef<HTMLDivElement>(null);
  // After the window has taken the focus.
  useEffect(() => {
    const frame = requestAnimationFrame(() => bar.current?.querySelector("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="log-search">
      <div className="toolbar" ref={bar}>
        <SearchBox value={query} onChange={(q) => { setQuery(q); setLimit(PAGE_SIZE); }} placeholder="A unit, an item, divine pulse, level up…" />
        <span className="toolbar-count" role="status">
          {searching ? (result.total ? plural(result.total, "match", "matches") : "") : typed.trim() ? `Type at least ${MIN_QUERY} letters` : ""}
        </span>
      </div>
      {searching && result.total === 0 && <p className="muted no-matches" role="status">Nothing in this run's logs matches.</p>}
      {byBattle(result.hits).map(([battle, hits]) => (
        <section key={battle.id}>
          <MomentsHeading battle={battle} />
          <ol className="moments">
            {hits.map((hit) => (
              <li key={hit.note ? "note" : hit.key}>
                <button type="button" className="moment" onClick={() => onOpen(hit, query.trim())}
                  title={hit.note ? "Open the battle" : "Open the battle's replay at this moment"}>
                  {hit.note ? <span className="moment-turn moment-note">Your note</span> : <MomentWhen turn={hit.turn} t={hit.t} />}
                  <span className={`moment-text${hit.undone ? " undone" : ""}`}>{hit.text}{hit.undone && <span className="moment-undone">undone by Divine Pulse</span>}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {result.total > result.hits.length && (
        <button type="button" className="btn small moments-more" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show more ({result.total - result.hits.length})</button>
      )}
    </div>
  );
}
