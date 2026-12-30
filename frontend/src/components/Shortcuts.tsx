/**
 * Keyboard shortcuts (shortcuts.ts): the app-wide keys (? for the sheet, g then a letter for a page, / to search the
 * page), the hook pages use for their own keys, and the ? sheet that lists them all. Keys act only outside text fields,
 * without Ctrl, ⌘ or Alt, and not while a window is open.
 */
import "./shortcuts.css";
import { Fragment, useEffect, useRef } from "react";
import type { Page } from "../routes";
import { IS_MAC } from "../platform";
import { createSequence, isFree, isTyping, shortcutSheet, stepIndex, type KeyLike } from "../shortcuts";
import { Icon } from "./Icon";
import { CONCEPT_ICON } from "../icons/concepts";
import { Modal } from "./Modal";

/** A window (dialog, Quick search, the sheet itself) is open: page keys wait until it closes. */
const windowOpen = () => !!document.querySelector(".modal-backdrop");

const free = (e: KeyboardEvent) => isFree(e as KeyLike) && !windowOpen();

/** The app's "g then a letter" sequence, so a page's own key doesn't also act on the letter after g. */
let appSequence: { waiting(now: number): boolean } | null = null;

/** The app's own keys. `pages` are the pages that can be opened now; `onSheet` opens the ? sheet. */
export function useAppShortcuts({ pages, go, onSheet }: { pages: readonly Page[]; go: (p: Page) => void; onSheet: () => void }) {
  const latest = useRef({ pages, go, onSheet });
  latest.current = { pages, go, onSheet };
  useEffect(() => {
    const sequence = createSequence();
    appSequence = sequence;
    const onKey = (e: KeyboardEvent) => {
      // Esc leaves a text field on the page, so the keys work again; a field with its own Esc (clear, cancel) stops it first.
      if (e.key === "Escape" && !e.defaultPrevented && !windowOpen() && isTyping(e.target)) (e.target as HTMLElement).blur();
      if (!free(e)) return;
      const { pages, go, onSheet } = latest.current;
      if (e.key === "?") {
        e.preventDefault();
        onSheet();
        return;
      }
      const waiting = sequence.waiting(performance.now());
      if (e.key === "/" && !waiting) {
        const box = [...document.querySelectorAll<HTMLInputElement>("main .search-box input")].find((i) => i.offsetParent !== null);
        if (box) {
          e.preventDefault();
          box.focus();
          box.select();
        }
        return;
      }
      const step = sequence.press(e.key, performance.now());
      if (step?.kind === "go" && pages.includes(step.page)) {
        e.preventDefault();
        go(step.page);
      } else if (waiting) {
        // g then a page that can't be opened now (Battle), or another letter: not the page's own key (b, Before battle).
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** A page's own keys (one letter each, or Enter), active while the page is shown. A handler returns false to let the
 * key through. */
export function usePageKeys(keys: Record<string, () => boolean | void>, active = true) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!free(e) || e.shiftKey || appSequence?.waiting(performance.now())) return;
      const run = latest.current[e.key];
      if (run && run() !== false) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);
}

/** Moves the focus through the page's elements matching `selector` (History's battle cards), keeping it in view. */
export function focusStep(selector: string, delta: number): boolean {
  const items = [...document.querySelectorAll<HTMLElement>(`main ${selector}`)].filter((el) => el.offsetParent !== null);
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = items[stepIndex(at, delta, items.length)];
  next.focus();
  next.scrollIntoView({ block: "nearest" });
  return true;
}

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" icon={<Icon name={CONCEPT_ICON.keyboard} />} className="shortcut-sheet">
      <p className="shortcut-note">These keys work outside text fields. Esc leaves a field.</p>
      <div className="shortcut-groups">
      {shortcutSheet(IS_MAC).map((group) => (
        <section key={group.title} className="shortcut-group">
          <h3>{group.title}</h3>
          <dl>
            {group.lines.map((line) => (
              <Fragment key={line.what}>
                <dt>
                  {line.keys.map((chord, i) => (
                    <Fragment key={i}>
                      {i > 0 && <span className="shortcut-then">then</span>}
                      {chord.map((k, j) => (
                        <Fragment key={k}>
                          {j > 0 && <span className="shortcut-plus">+</span>}
                          <kbd>{k}</kbd>
                        </Fragment>
                      ))}
                    </Fragment>
                  ))}
                </dt>
                <dd>{line.what}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
      </div>
    </Modal>
  );
}
