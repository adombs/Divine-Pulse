/**
 * Quick search: Ctrl+K (⌘K on a Mac) or the sidebar's Search opens a box over any page; type a name and Enter goes
 * to that page, unit or Archive entry.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNav } from "../nav";
import { IS_MAC } from "../platform";
import { findEntries, searchEntries, type SearchSources } from "../quickSearch";
import { useReference } from "../reference/types";
import { useSpoiler } from "../spoilers";
import { ErrorBoundary } from "./ErrorBoundary";
import { Modal } from "./Modal";
import "./quick-search.css";

type Props = Pick<SearchSources, "pages" | "units">;

function Results({ pages, units, onClose }: Props & { onClose: () => void }) {
  const nav = useNav();
  const data = useReference();
  const [storyClasses] = useSpoiler("storyClasses");
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const entries = useMemo(() => searchEntries({ pages, units, data, storyClasses }), [pages, units, data, storyClasses]);
  const found = useMemo(() => findEntries(entries, query), [entries, query]);
  const current = Math.min(at, found.length - 1);

  // After the window has taken the focus itself.
  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current, found]);

  const open = (index: number) => {
    const entry = found[index];
    if (!entry) return;
    onClose();
    nav.go(entry.route);
  };

  return (
    <>
      <input
        ref={input}
        className="search quick-search-input"
        type="text"
        role="combobox"
        aria-label="Search pages, units and the Archive"
        aria-expanded={found.length > 0}
        aria-controls={id}
        aria-activedescendant={found.length ? `${id}-${current}` : undefined}
        placeholder="Page, unit, class, item…"
        autoComplete="off"
        spellCheck={false}
        maxLength={60}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (found.length) setAt((current + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            open(current);
          }
        }}
      />
      <ul ref={list} id={id} className="quick-search-results" role="listbox" aria-label="Results">
        {found.map((entry, i) => (
          <li
            key={`${entry.kind}-${entry.name}-${entry.route.id ?? ""}`}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === current}
            onMouseMove={() => setAt(i)}
            // Keeps the focus in the box.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => open(i)}
          >
            <span>{entry.name}</span>
            <span className="muted">{entry.kind}</span>
          </li>
        ))}
      </ul>
      {!found.length && <p className="muted" role="status">Nothing by that name.</p>}
    </>
  );
}

export function QuickSearch({ open, onOpen, onClose, ...sources }: Props & { open: boolean; onOpen: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (e.defaultPrevented || !command || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      // Not over another window: going elsewhere would leave it open.
      if (!document.querySelector(".modal-backdrop")) onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);

  return (
    <Modal open={open} onClose={onClose} title="Search" className="quick-search">
      {/* Reference data that can't be read fails this window only, not the app. */}
      <ErrorBoundary resetKey={String(open)}>
        <Results {...sources} onClose={onClose} />
      </ErrorBoundary>
    </Modal>
  );
}
