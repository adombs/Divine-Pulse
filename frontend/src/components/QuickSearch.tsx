/**
 * Quick search: Ctrl+K (⌘K on a Mac) or the sidebar's Search opens a box over any page; type a name and Enter goes
 * to that page, unit, recorded battle, achievement, run, Settings section or Archive entry.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNav } from "../nav";
import { IS_MAC } from "../platform";
import { findEntries, rememberPick, searchBattles, searchEntries, type SearchSources } from "../quickSearch";
import { useRunBattles } from "../runBattles";
import { ACHIEVEMENTS } from "./battle/runAchievements";
import { battleName } from "./battle/scenarios";
import { useReference } from "../reference/types";
import { useSpoiler } from "../spoilers";
import { CONCEPT_ICON } from "../icons/concepts";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { useGameFeatures } from "../gameContext";
import "./quick-search.css";

type Props = Pick<SearchSources, "pages" | "units" | "runs"> & {
  /** The loaded run, whose recorded battles are found (null with none), and its battle version. */
  runId: string | null;
  battleVersion: number;
};

// The last few entries picked, listed first while nothing is typed. Kept in the window's storage.
const RECENT_KEY = "divine-pulse-quick-search-recent";

function readRecent(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? saved.filter((r): r is string => typeof r === "string") : [];
  } catch {
    return [];
  }
}

function Results({ pages, units, runs, runId, battleVersion, onClose }: Props & { onClose: () => void }) {
  const nav = useNav();
  const reference = useReference();
  const features = useGameFeatures();
  // Another game's run: none of Three Houses' characters, classes or items.
  const data = features.reference ? reference : null;
  const [storyClasses] = useSpoiler("storyClasses");
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  // Read only while the box is open (Results is mounted then), from the copy History and the Roster share.
  const read = useRunBattles(runId, battleVersion);
  const battles = useMemo(() => {
    if (read.state !== "ready") return [];
    const byId = new Map(read.battles.map((b) => [b.id, b]));
    return searchBattles(read.battles, (id) => battleName(byId.get(id)!).title);
  }, [read]);
  const entries = useMemo(() => searchEntries({ pages, units, data, storyClasses, battles, runs, windows: features.rosterWindows, achievements: battles.length ? ACHIEVEMENTS : [] }), [pages, units, data, storyClasses, battles, runs, features]);
  const [recent] = useState(readRecent);
  const found = useMemo(() => findEntries(entries, query, undefined, recent), [entries, query, recent]);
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
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(rememberPick(recent, entry)));
    } catch {
      // Storage unavailable: the pick isn't remembered.
    }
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
        aria-label="Search pages, units, battles, achievements, runs, Settings and the Archive"
        aria-expanded={found.length > 0}
        aria-controls={id}
        aria-activedescendant={found.length ? `${id}-${current}` : undefined}
        placeholder="Page, unit, battle, class, item…"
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
            <span className="quick-search-name">
              <span>{entry.name}</span>
              {entry.detail && <span className="muted small">{entry.detail}</span>}
            </span>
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
    <Modal open={open} onClose={onClose} title="Search" icon={<Icon name={CONCEPT_ICON.search} />} className="quick-search">
      {/* Reference data that can't be read fails this window only, not the app (Modal's own boundary). */}
      <Results {...sources} onClose={onClose} />
    </Modal>
  );
}
