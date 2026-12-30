/**
 * The moments of a replay worth jumping to (#547): one of your units falling, a level-up, a Divine Pulse, and the
 * player's bookmarks. The replay bar (replay.tsx) steps to the previous or next one, and its timeline marks them. Pure,
 * so it is tested on its own (scripts/test-replay-moments.mjs).
 */

export type MomentKind = "fall" | "level" | "pulse" | "bookmark";

export const MOMENT_KINDS: readonly MomentKind[] = ["fall", "level", "pulse", "bookmark"];

/** What each kind is called in the replay bar's menu and its buttons' titles. */
export const MOMENT_NAME: Readonly<Record<MomentKind, string>> = { fall: "Falls", level: "Level-ups", pulse: "Divine Pulses", bookmark: "Bookmarks" };

export interface Moment {
  /** The replay beat it happens at. */
  beat: number;
  kind: MomentKind;
  /** The log row's text ("Leonie fell."), or the Divine Pulse's number. */
  text: string;
}

/** Just what is read from a log row (model.ts Item). */
export interface MomentItem {
  key: string;
  t: number;
  kind: string;
  text: string;
  branch: number;
  beat?: number | null;
  beats?: number[];
}

const KIND_OF: Readonly<Record<string, MomentKind>> = { fell: "fall", level_up: "level" };

/** Just what is read from a replay beat (chronicle.ts Beat): its Divine Pulse use (null for an action) and when. */
export interface MomentBeat {
  pulse: number | null;
  t: number;
}

/** The beat a row with none of its own is shown at: the last one at or before it (a level-up comes with the fight that
 * earned it, which the tracker logs as an event without a place in the game's history). */
function beatAtTime(beats: readonly MomentBeat[], t: number): number | null {
  let found: number | null = null;
  for (let i = 0; i < beats.length && beats[i].t <= t; i++) found = i;
  return found;
}

/** The battle's moments in replay order. `items`: the chronicle's log rows; `beats`: the replay's beats; `bookmarked`:
 * the keys of the bookmarked rows. Only what happened in the timeline that stands counts (an action undone by a
 * Divine Pulse isn't a moment), and each beat has each kind once. */
export function replayMoments(items: readonly MomentItem[], beats: readonly MomentBeat[], bookmarked: ReadonlySet<string> = new Set()): Moment[] {
  const pulses = beats.map((b) => b.pulse);
  const out: Moment[] = [];
  const seen = new Set<string>();
  const add = (beat: number | null | undefined, kind: MomentKind, text: string) => {
    if (beat === null || beat === undefined || beat < 0 || beat >= pulses.length || seen.has(`${beat}:${kind}`)) return;
    seen.add(`${beat}:${kind}`);
    out.push({ beat, kind, text });
  };
  for (const item of items) {
    const own = item.beats?.[0] ?? item.beat;
    // A row the replay can't show (absent: not from the chronicle) has no moment; one with no beat of its own, at its time.
    const beat = own === null && item.branch === 0 ? beatAtTime(beats, item.t) : own;
    if (bookmarked.has(item.key)) add(beat, "bookmark", item.text);
    const kind = KIND_OF[item.kind];
    if (kind && item.branch === 0) add(beat, kind, item.text);
  }
  pulses.forEach((pulse, beat) => {
    if (pulse !== null) add(beat, "pulse", `Divine Pulse ${pulse + 1}`);
  });
  return out.sort((a, b) => a.beat - b.beat || MOMENT_KINDS.indexOf(a.kind) - MOMENT_KINDS.indexOf(b.kind));
}

/** The moment to jump to from beat `at` (null: the end, showing now) going `dir` (1 next, -1 previous), among
 * `kinds`; null when there is none that way. */
export function stepMoment(moments: readonly Moment[], at: number | null, end: number, dir: 1 | -1, kinds: ReadonlySet<MomentKind>): Moment | null {
  const from = at ?? end;
  const pick = moments.filter((m) => kinds.has(m.kind));
  if (dir === 1) return pick.find((m) => m.beat > from) ?? null;
  for (let i = pick.length - 1; i >= 0; i--) if (pick[i].beat < from) return pick[i];
  return null;
}

/** The replay bar's choice of what to jump to: every kind, or one. */
export type MomentFilter = "all" | MomentKind;

/** The choice kept between visits (keptChoices.readKeptName gives the saved name); anything unknown is "all". */
export function momentFilter(saved: string): MomentFilter {
  return (MOMENT_KINDS as readonly string[]).includes(saved) ? (saved as MomentKind) : "all";
}

/** The kinds a choice jumps to. */
export function kindsOf(filter: MomentFilter): ReadonlySet<MomentKind> {
  return new Set(filter === "all" ? MOMENT_KINDS : [filter]);
}
