/**
 * Keyboard shortcuts: which keys do what, the guard that keeps them out of the way while typing, and the "g then a
 * letter" sequence that goes to a page. Pure, so it is tested on its own (scripts/test-shortcuts.mjs); Shortcuts.tsx
 * wires it to the app, and its ? sheet lists SHORTCUT_SHEET.
 */
import type { Page } from "./routes";

/** g then one of these goes to that page. */
export const GO_KEYS: Readonly<Record<string, Page>> = { r: "roster", b: "battle", h: "history", a: "archive", s: "supports", u: "runs" };

/** How long after g the second key still counts, in milliseconds. */
export const SEQUENCE_MS = 1500;

/** Just what the guard and the sequence read from a KeyboardEvent, so tests can pass plain objects. */
export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
}

interface ElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  type?: string;
}

const TEXT_INPUTS = new Set(["text", "search", "email", "number", "password", "tel", "url", "date", "time", "datetime-local", "month", "week", ""]);

/** Typing in a field: a text input, a text area, a select or editable text. Checkboxes, buttons and ranges aren't. */
export function isTyping(target: unknown): boolean {
  const el = target as ElementLike | null | undefined;
  if (!el || typeof el !== "object") return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return TEXT_INPUTS.has((el.type ?? "").toLowerCase());
  return false;
}

/** Whether a key press is free for a shortcut: not typing, no Ctrl, ⌘ or Alt (the browser's and window's own), not
 * already handled. Shift is allowed, since ? needs it. */
export function isFree(e: KeyLike): boolean {
  return !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target);
}

export type SequenceResult = { kind: "go"; page: Page } | { kind: "pending" } | null;

/** The "g then a letter" state: feed it each free key press with the time; it says when to go somewhere. */
export function createSequence(ms = SEQUENCE_MS) {
  let since: number | null = null;
  return {
    press(key: string, now: number): SequenceResult {
      const waiting = since !== null && now - since <= ms;
      since = null;
      if (waiting) {
        const page = GO_KEYS[key.toLowerCase()];
        if (page) return { kind: "go", page };
      }
      if (key === "g") {
        since = now;
        return { kind: "pending" };
      }
      return null;
    },
    /** Whether g was pressed and still waits for its letter. */
    waiting(now: number) {
      return since !== null && now - since <= ms;
    },
  };
}

/** Moves through a list: the index `delta` away from `at` (-1 for nothing focused yet), kept inside the list. */
export function stepIndex(at: number, delta: number, length: number): number {
  if (!length) return -1;
  if (at < 0) return delta > 0 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, at + delta));
}

export interface ShortcutLine {
  keys: string[][];
  what: string;
}

export interface ShortcutGroup {
  title: string;
  lines: ShortcutLine[];
}

const PAGE_NAME: Record<Page, string> = { home: "Home", roster: "Roster", battle: "Battle", history: "History", archive: "Archive", supports: "Supports", runs: "Runs", settings: "Settings" };

/** The ? sheet. `mac` names ⌘ and ⌥ for the app's own keys. Each `keys` entry is one chord; several are a sequence. */
export function shortcutSheet(mac: boolean): ShortcutGroup[] {
  const command = mac ? "⌘" : "Ctrl";
  return [
    {
      title: "Anywhere",
      lines: [
        { keys: [["?"]], what: "Show this list" },
        ...Object.entries(GO_KEYS).map(([key, page]) => ({ keys: [["g"], [key]], what: `Go to ${PAGE_NAME[page]}` })),
        { keys: [[command, "K"]], what: "Search everything" },
        { keys: [["/"]], what: "Search this page" },
        { keys: [["Esc"]], what: "Clear the search box, or close a window" },
        { keys: mac ? [["⌘", "["]] : [["Alt", "←"]], what: "Back to where you were" },
      ],
    },
    {
      title: "Roster",
      lines: [
        { keys: [["j"]], what: "Next unit" },
        { keys: [["k"]], what: "Previous unit" },
        { keys: [["p"]], what: "Open the unit's Planner" },
        { keys: [["b"]], what: "Open Before battle" },
        { keys: [["c"]], what: "Open Compare units" },
        { keys: [["s"]], what: "Open the unit's story" },
      ],
    },
    {
      title: "History",
      lines: [
        { keys: [["j"]], what: "Next battle" },
        { keys: [["k"]], what: "Previous battle" },
        { keys: [["Enter"]], what: "Open the battle" },
      ],
    },
    {
      title: "Battle replay",
      lines: [
        { keys: [["]"]], what: "Next moment: a fall, level-up, Divine Pulse or bookmark" },
        { keys: [["["]], what: "Previous moment" },
      ],
    },
  ];
}
