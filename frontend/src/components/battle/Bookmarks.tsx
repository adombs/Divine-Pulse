/**
 * History's Bookmarks (#342): every moment bookmarked with the star in a battle's log, battle by battle. Each opens the
 * battle's Overview with the replay and log at that moment (the `moment=` link log search uses); a label can be
 * written or changed here, and a bookmark removed (with Undo, which puts it back with its label). A bookmark whose row the log no longer has is listed but can't be
 * opened. Styles: log-search.css.
 */
import { useContext, useMemo, useRef, useState } from "react";
import { api, type Battle } from "../../api";
import { isCompanion } from "../../companion";
import { CONCEPT_ICON } from "../../icons/concepts";
import { bookmarkEntries, LABEL_MAX, putBackBookmark, rememberBookmarks, relabel } from "../../bookmarks";
import { ToastContext } from "../Toasts";
import { clock } from "../../format";
import { useNav } from "../../nav";
import { Section } from "../layout";
import { rowsOf } from "./LogSearch";
import { battleName } from "./scenarios";

export function BookmarksSection({ battles }: { battles: readonly Battle[] }) {
  const nav = useNav();
  // Changes made here, by battle, until History's battles arrive again with them.
  const [edited, setEdited] = useState<Record<string, Battle["bookmarks"]>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const shown = useMemo(() => battles.map((b) => (edited[b.id] && edited[b.id] !== b.bookmarks ? { ...b, bookmarks: edited[b.id] } : b)), [battles, edited]);
  const entries = useMemo(() => bookmarkEntries(shown, rowsOf), [shown]);
  // The battles as shown now, for an Undo pressed after other changes (#372).
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const toasts = useContext(ToastContext);
  if (!entries.length) return null;

  const save = (battle: Battle, next: NonNullable<Battle["bookmarks"]>) => {
    setEdited((e) => ({ ...e, [battle.id]: next }));
    setFailed(null);
    api.setBookmarks(battle.run_id, battle.id, next).then(
      (r) => { rememberBookmarks(battle.id, r.bookmarks); setEdited((e) => ({ ...e, [battle.id]: r.bookmarks })); },
      (err: Error) => { setEdited((e) => { const { [battle.id]: _, ...rest } = e; return rest; }); setFailed(err.message); },
    );
  };

  return (
    <Section title="Bookmarks" icon={CONCEPT_ICON.star}>
      <p className="muted small bookmarks-note">Moments you starred in a battle's log. Open one to replay the battle from there.</p>
      {failed && <p className="notice" role="alert">Couldn't save the bookmarks: {failed}</p>}
      <ol className="log-search-hits bookmarks-list">
        {entries.map(({ battle, bookmark, text, turn }) => {
          const list = battle.bookmarks ?? [];
          return (
            <li key={`${battle.id}:${bookmark.key}`} className="bookmark-entry">
              {text !== null ? (
                <button type="button" className="link-btn log-search-hit" title="Open the battle's replay at this moment"
                  onClick={() => nav.go({ page: "battle", id: battle.id, moment: bookmark.key })}>
                  <span className="log-search-where">
                    <b>{battleName(battle).title}</b>
                    <span className="muted small">{new Date(battle.started_at).toLocaleDateString()} · {turn !== null ? `Turn ${turn}` : "Before turn 1"} · {clock(bookmark.t)}</span>
                  </span>
                  <span className="log-search-text">{text}</span>
                </button>
              ) : (
                <span className="log-search-hit bookmark-gone">
                  <span className="log-search-where">
                    <b>{battleName(battle).title}</b>
                    <span className="muted small">{new Date(battle.started_at).toLocaleDateString()} · {clock(bookmark.t)}</span>
                  </span>
                  <span className="muted">This moment is no longer in the battle's log.</span>
                </span>
              )}
              {isCompanion() ? bookmark.label && <span className="muted">{bookmark.label}</span> : <span className="bookmark-tools">
                <input type="text" className="bookmark-label" maxLength={LABEL_MAX} defaultValue={bookmark.label}
                  placeholder="Add a label" aria-label={`Label for this bookmark in ${battleName(battle).title}`}
                  onBlur={(e) => { if (e.target.value.trim() !== bookmark.label) save(battle, relabel(list, bookmark.key, e.target.value)); }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                <button type="button" className="btn small" onClick={() => {
                  save(battle, list.filter((b) => b.key !== bookmark.key));
                  toasts?.push({
                    kind: "ok", title: `Removed a bookmark in ${battleName(battle).title}`, body: bookmark.label ? `“${bookmark.label}”` : undefined, ttl: 9000,
                    action: { label: "Undo", run: () => { const now = shownNow.current.find((b) => b.id === battle.id) ?? battle; save(now, putBackBookmark(now.bookmarks ?? [], bookmark)); } },
                  });
                }}>Remove</button>
              </span>}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
