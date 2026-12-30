/**
 * History's Bookmarks tab (#342): every moment bookmarked with the star in a battle's log, battle by battle. Each opens the
 * battle's Overview with the replay and log at that moment (the `moment=` link log search uses); a label can be
 * written or changed here, and a bookmark removed (with Undo, which puts it back with its label). A bookmark whose row the log no longer has is listed but can't be
 * opened. Styles: log-search.css.
 */
import { useContext, useMemo, useRef, useState } from "react";
import { api, type Battle } from "../../api";
import { isCompanion } from "../../companion";
import { CONCEPT_ICON } from "../../icons/concepts";
import { bookmarkEntries, currentBookmarks, LABEL_MAX, putBackBookmark, rememberBookmarks, relabel } from "../../bookmarks";
import { ToastContext } from "../Toasts";
import { clock } from "../../format";
import { useNav } from "../../nav";
import { Icon } from "../Icon";
import { EmptyState } from "../layout";
import { byBattle, MomentsHeading, MomentWhen, rowsOf } from "./LogSearch";
import { battleName } from "./scenarios";

export function BookmarksSection({ battles }: { battles: readonly Battle[] }) {
  const nav = useNav();
  // Changes made here, by battle, until History's battles arrive again with them.
  const [edited, setEdited] = useState<Record<string, Battle["bookmarks"]>>({});
  const [failed, setFailed] = useState<string | null>(null);
  // A star put on a battle's log since the battles were read is only in currentBookmarks.
  const shown = useMemo(() => battles.map((b) => ({ ...b, bookmarks: edited[b.id] ?? currentBookmarks(b) })), [battles, edited]);
  // The rows are worked out once for the battle as it was read, whatever its bookmarks.
  const entries = useMemo(() => {
    const read = new Map(battles.map((b) => [b.id, b]));
    return bookmarkEntries(shown, (b) => rowsOf(read.get(b.id) ?? b));
  }, [battles, shown]);
  // The battles as shown now, for an Undo pressed after other changes (#372).
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const toasts = useContext(ToastContext);
  if (!entries.length) return <EmptyState title="No bookmarks yet">Star a line in a recorded battle's log to keep that moment here.</EmptyState>;

  const save = (battle: Battle, next: NonNullable<Battle["bookmarks"]>) => {
    setEdited((e) => ({ ...e, [battle.id]: next }));
    setFailed(null);
    api.setBookmarks(battle.run_id, battle.id, next).then(
      (r) => { rememberBookmarks(battle.id, r.bookmarks); setEdited((e) => ({ ...e, [battle.id]: r.bookmarks })); },
      (err: Error) => { setEdited((e) => { const { [battle.id]: _, ...rest } = e; return rest; }); setFailed(err.message); },
    );
  };

  const remove = (battle: Battle, bookmark: NonNullable<Battle["bookmarks"]>[number]) => {
    save(battle, (battle.bookmarks ?? []).filter((b) => b.key !== bookmark.key));
    toasts?.push({
      kind: "ok", title: `Removed a bookmark in ${battleName(battle).title}`, body: bookmark.label ? `“${bookmark.label}”` : undefined, ttl: 9000,
      action: { label: "Undo", run: () => { const now = shownNow.current.find((b) => b.id === battle.id) ?? battle; save(now, putBackBookmark(now.bookmarks ?? [], bookmark)); } },
    });
  };

  return (
    <div className="bookmarks">
      {failed && <p className="notice" role="alert">Couldn't save the bookmarks: {failed}</p>}
      {byBattle(entries).map(([battle, list]) => (
        <section key={battle.id}>
          <MomentsHeading battle={battle} />
          <ol className="moments">
            {list.map(({ bookmark, text, turn }) => (
              <li key={bookmark.key}>
                {text !== null ? (
                  <button type="button" className="moment" title="Open the battle's replay at this moment"
                    onClick={() => nav.go({ page: "battle", id: battle.id, moment: bookmark.key })}>
                    <MomentWhen turn={turn} t={bookmark.t} />
                    <span className="moment-text">{text}</span>
                  </button>
                ) : (
                  <span className="moment">
                    <span className="moment-turn">—</span>
                    <span className="moment-time">{clock(bookmark.t)}</span>
                    <span className="moment-text muted">This moment is no longer in the battle's log.</span>
                  </span>
                )}
                {isCompanion() ? bookmark.label && <span className="bookmark-label-text">{bookmark.label}</span> : <>
                  <input key={bookmark.label} type="text" className="bookmark-label" maxLength={LABEL_MAX} defaultValue={bookmark.label}
                    placeholder="Add a label" aria-label={`Label for this bookmark in ${battleName(battle).title}`}
                    onBlur={(e) => { if (e.target.value.trim() !== bookmark.label) save(battle, relabel(battle.bookmarks ?? [], bookmark.key, e.target.value)); }}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  <button type="button" className="icon-btn" title="Remove the bookmark" aria-label="Remove the bookmark" onClick={() => remove(battle, bookmark)}>
                    <Icon name={CONCEPT_ICON.delete} />
                  </button>
                </>}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
