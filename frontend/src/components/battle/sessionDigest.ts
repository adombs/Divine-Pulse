/**
 * Since you last played (Home): what the run's last play session did, from its chronicle (runChronicle.ts). A session
 * is the newest stretch of finished battles with no break of more than SESSION_BREAK_MS between one battle's end and
 * the next one's start. Pure, so it is tested on its own (scripts/test-session-digest.mjs).
 */
import type { Battle } from "../../api";
import type { ChronicleEntry } from "./runChronicle";

/** A pause longer than this between two battles starts a new session. */
export const SESSION_BREAK_MS = 3 * 60 * 60 * 1000;

export interface DigestBattle {
  battle: Battle;
  title: string;
  /** The turn it ended on (null: not read). */
  turns: number | null;
  falls: number;
}

export interface SessionDigest {
  /** Names the session for Dismiss: its newest battle's id. */
  key: string;
  battles: DigestBattle[];
  /** Units that gained levels over the session, most levels first. */
  levels: { name: string; from: number; to: number }[];
  joined: string[];
  classes: { name: string; from: string; to: string }[];
  mastered: { name: string; classes: string[] }[];
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** The chronicle's entries (oldest first) of the newest session; empty without finished battles. */
export function lastSession(entries: readonly ChronicleEntry[], breakMs = SESSION_BREAK_MS): ChronicleEntry[] {
  let start = entries.length - 1;
  if (start < 0) return [];
  while (start > 0) {
    const gap = time(entries[start].battle.started_at) - time(entries[start - 1].battle.ended_at);
    if (!(gap <= breakMs)) break;
    start -= 1;
  }
  return entries.slice(start);
}

/** The digest of the newest session, or null when the run has no finished battle. */
export function sessionDigest(entries: readonly ChronicleEntry[], breakMs = SESSION_BREAK_MS): SessionDigest | null {
  const session = lastSession(entries, breakMs);
  if (!session.length) return null;
  const first = new Map<string, { name: string; level: number }>();
  const last = new Map<string, { name: string; level: number }>();
  const joined: string[] = [];
  const classes: SessionDigest["classes"] = [];
  const mastered: SessionDigest["mastered"] = [];
  for (const e of session) {
    for (const u of e.battle.units) {
      if (u.guest) continue;
      if (!first.has(u.key)) first.set(u.key, { name: u.name, level: u.start_level ?? u.level });
      last.set(u.key, { name: u.name, level: u.level });
    }
    for (const h of e.before) {
      if (h.kind === "joined") joined.push(...h.names);
      else if (h.kind === "class") classes.push({ name: h.name, from: h.from, to: h.to });
      else if (h.kind === "mastered") mastered.push({ name: h.name, classes: h.classes });
    }
  }
  const levels = [...last].flatMap(([key, now]) => {
    const was = first.get(key)!.level;
    return now.level > was ? [{ name: now.name, from: was, to: now.level }] : [];
  });
  levels.sort((a, b) => b.to - b.from - (a.to - a.from) || a.name.localeCompare(b.name));
  return {
    key: session[session.length - 1].battle.id,
    battles: session.map((e) => ({ battle: e.battle, title: e.title, turns: e.battle.turn, falls: e.during.filter((h) => h.kind === "fell").length })),
    levels,
    joined,
    classes,
    mastered,
  };
}

/** A battle's line: "12 turns, 1 fall". */
export function battleFacts(b: DigestBattle): string {
  const parts = [];
  if (b.turns !== null) parts.push(`${b.turns} ${b.turns === 1 ? "turn" : "turns"}`);
  parts.push(b.falls ? `${b.falls} ${b.falls === 1 ? "fall" : "falls"}` : "no one fell");
  return parts.join(", ");
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The session in a line: "2 battles · 14 level-ups · 1 fall · Leonie joined". */
export function digestSummary(d: SessionDigest): string {
  const levels = d.levels.reduce((n, l) => n + l.to - l.from, 0);
  const falls = d.battles.reduce((n, b) => n + b.falls, 0);
  return [
    count(d.battles.length, "battle"),
    levels && count(levels, "level-up"),
    falls && count(falls, "fall"),
    d.joined.length && (d.joined.length === 1 ? `${d.joined[0]} joined` : `${d.joined.length} joined`),
    d.classes.length && count(d.classes.length, "class change"),
    d.mastered.length && count(d.mastered.reduce((n, m) => n + m.classes.length, 0), "class mastered", "classes mastered"),
  ].filter(Boolean).join(" · ");
}

/** Where Dismiss keeps the session it hid. */
export const DIGEST_DISMISSED_KEY = "divine-pulse-digest-dismissed";
