/**
 * A finished battle's result as a picture to post (BattlePicture.tsx): what the card says, worked out from the battle
 * and its awards (moreStats.ts `battleAwards`), which the page resolves to names and titles first. Pure, so it can be
 * tested without the page.
 */
import type { Battle } from "../../api";
import { clock } from "../../format.ts";

/** The card's size in CSS pixels, and so the PNG's: 16:9 at 1200 wide, which Discord and forums show whole. */
export const PICTURE_W = 1200;
export const PICTURE_H = 675;

/** Awards shown beside the MVP, and fallen units named before "and N more". */
export const MAX_AWARDS = 4;
export const MAX_FALLEN = 5;
/** Longest name or title before it is cut with an ellipsis, so one long name can't push the card's figures apart. */
export const MAX_NAME = 28;
export const MAX_TITLE = 48;

/** An award with its winner's name: "MVP · Felix · 12". */
export interface PictureAward {
  key: string;
  title: string;
  name: string;
  value: string;
}

export interface PictureFacts {
  title: string;
  /** The battle's kind and place: "Main Story · Gronder Field". Empty when neither is known. */
  where: string;
  run: string;
  /** When it was fought, as a date ("Dec 21, 2026"). */
  date: string;
  /** The key numbers, in the card's order. */
  stats: { label: string; value: string }[];
  /** "No one fell", "Ashe fell", "Ashe, Leonie and 2 more fell". */
  falls: string;
  fallen: number;
  mvp: PictureAward | null;
  awards: PictureAward[];
}

export interface PictureInput {
  battle: Battle;
  /** The battle's name and its kind and place, as scenarios.ts names them. */
  title: string;
  kind?: string | null;
  place?: string | null;
  run?: string | null;
  seconds: number;
  /** The battle's awards in AWARDS order, each with its winner's name and the award's title. */
  awards: PictureAward[];
  /** The names of your units lost in the battle (marks.tsx `isLost`), in the battle's unit order. */
  fallen: string[];
}

/** `text` cut to `max` characters with an ellipsis. */
export function shorten(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Who fell, in a line: names up to MAX_FALLEN, the rest counted. */
export function fallsText(names: string[]): string {
  if (!names.length) return "No one fell";
  const shown = names.slice(0, names.length > MAX_FALLEN ? MAX_FALLEN - 1 : MAX_FALLEN).map((n) => shorten(n, MAX_NAME));
  const rest = names.length - shown.length;
  const parts = rest ? [...shown, `${rest} more`] : shown;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${list} fell`;
}

/** The date a battle was fought, short and in the reader's own format. */
export function pictureDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function pictureFacts({ battle: b, title, kind, place, run, seconds, awards, fallen }: PictureInput): PictureFacts {
  const stats: PictureFacts["stats"] = [];
  if (b.turn !== null) stats.push({ label: b.turn === 1 ? "Turn" : "Turns", value: String(b.turn) });
  stats.push({ label: "Time", value: clock(seconds) });
  if (b.enemies_defeated !== null) stats.push({ label: "Killed", value: String(b.enemies_defeated) });
  stats.push({ label: b.units.length === 1 ? "Unit" : "Units", value: String(b.units.length) });
  stats.push({ label: b.divine_pulses === 1 ? "Divine Pulse" : "Divine Pulses", value: String(b.divine_pulses) });
  const named = (a: PictureAward): PictureAward => ({ ...a, name: shorten(a.name, MAX_NAME) });
  const mvp = awards.find((a) => a.key === "mvp");
  return {
    title: shorten(title, MAX_TITLE),
    where: [kind, place].filter(Boolean).join(" · "),
    run: shorten(run ?? "", MAX_TITLE),
    date: pictureDate(b.started_at),
    stats,
    falls: fallsText(fallen),
    fallen: fallen.length,
    mvp: mvp ? named(mvp) : null,
    awards: awards.filter((a) => a.key !== "mvp").slice(0, MAX_AWARDS).map(named),
  };
}

/** The saved file's name: "<run> - <battle>.png", or the battle alone. */
export function pictureFilename(title: string, run?: string | null): string {
  return `${[run, title].filter((s) => s && s.trim()).join(" - ") || "Battle"}.png`;
}

/** Whether a battle can be saved as a picture, and if not, why. */
export function pictureBlocker(battle: Pick<Battle, "active" | "ended_at">): string | null {
  return battle.active || !battle.ended_at ? "The picture is ready once the battle ends" : null;
}

/** For the card's screen-reader text and the window's alt text. */
export function pictureSummary(f: PictureFacts): string {
  const bits = [f.title, ...f.stats.map((s) => `${s.label} ${s.value}`), f.falls];
  if (f.mvp) bits.push(`MVP ${f.mvp.name}`);
  return bits.join(", ");
}
