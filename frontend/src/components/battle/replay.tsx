/**
 * Replaying a battle on the map, beat by beat from the one chronology (chronicle.ts): which beat is shown (or now),
 * playing, and the controls, a timeline under the map. Shared by the Map tab and the Overview's map.
 *
 * Stepping forward one beat (Play, or Next step) animates it in stages, at the speed set in Settings > Battle Replay:
 * the unit acting moves first, then acts (an attack, a heal), then whoever fell or left the map fades away and
 * whoever arrived fades in. Consecutive actions of one phase aimed at the same unit, or each unit at itself (moves),
 * play together (moveRuns.ts), each starting a share of the one before's time after it (the stagger: 0 all at once,
 * 1 one after another), the camera keeping all of them in view. A Divine Pulse plays as a rewind: the rewind indicator in the middle of the map (RewindIndicator.tsx), and the steps it
 * undid played backwards, while the timeline and the log stay on the Divine Pulse. Any other jump shows the beat at once.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { overlaySizeStyle } from "../../exporting/videoLog";
import { Icon, IconButton } from "../Icon";
import { NotchedRange, StepSlider } from "../Slider";
import type { Battle } from "../../api";
import { plural } from "../../format";
import { clock } from "../../format";
import { hpShare, Item } from "./model";
import { Action, Board, boardAt, boardNow, Frame, PHASE, phaseArmy, stepAction, stepLabel, type StepKinds, turnStarts } from "./map";
import { actionKinds, type Beat, type Chronicle } from "./chronicle";
import { actingBeats, CONDENSED_KEEP, condensedEntries, type CondensedEntry } from "./replayLabels";
import { BattleNavContext, KeyNumber, keyNumbers, teamNumber } from "./parts";
import { actionRuns, type MoveRuns } from "./moveRuns";
import type { Team, TeamCount } from "./marks";
import { kindsOf, MOMENT_KINDS, MOMENT_NAME, momentFilter, replayMoments, stepMoment, type Moment } from "./replayMoments";
import { readKeptName, useKept } from "../../keptChoices";
import { usePageKeys } from "../Shortcuts";
import { IconSelect } from "./IconSelect";
import "./replay-moments.css";

/** Each stage of a step's animation at normal speed (ms): moving (a base, and per tile, up to a most), acting, the
 * fades, and a pause before the next step while playing (longer at the start of a phase, to read its banner). */
const MOVE_MS = { base: 140, tile: 90, most: 700 };
const ACT_MS = 560;
const FADE_MS = 420;
const HOLD_MS = 220;
const PHASE_HOLD_MS = 650;

/** A Divine Pulse's rewind (ms at normal speed): the badge popping in, each undone action (taking 1 / REWIND_SPEED of
 * the time it took going forward at the same speed: its move, its action and its pause), then the badge fading away. */
const REWIND_IN_MS = 380;
const REWIND_OUT_MS = 520;
const REWIND_SPEED = 2;

/** The replay speeds Settings offers. */
export const REPLAY_SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4] as const;

/** The same speed stops on the map, in Settings and in the video export (`labelled`: its name in front, as a form row). */
export function ReplaySpeedSlider({ value, onChange, labelled }: { value: number; onChange: (value: number) => void; labelled?: boolean }) {
  const stop = REPLAY_SPEEDS.reduce((best, speed, i) => Math.abs(speed - value) < Math.abs(REPLAY_SPEEDS[best] - value) ? i : best, 0);
  return (
    <StepSlider
      label={labelled ? "Speed" : "Replay speed"}
      bare={!labelled}
      stops={REPLAY_SPEEDS.length}
      value={stop}
      onChange={(i) => onChange(REPLAY_SPEEDS[i])}
      valueText={`${value}× speed`}
      icon={CONCEPT_ICON.speed}
      variant="timeline"
      slim
      after={<span className="replay-speed-value">{value}×</span>}
    />
  );
}

/** When each stage of a step's animation ends (ms from the step's start): moving, acting, fading, and the step. */
export interface Timing {
  move: number;
  act: number;
  fade: number;
  total: number;
}

/** How grouped actions play unless Settings says otherwise: each starting 30% of the way through the one before. */
export const DEFAULT_STAGGER = 0.3;
/** The stagger stops Settings and the video export offer (a share of the action before). */
export const STAGGER_STOPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;

/** The stagger slider: 0% plays grouped actions at the same time, 100% one after another, as if not grouped. */
export function StaggerSlider({ value, onChange, labelled }: { value: number; onChange: (value: number) => void; labelled?: boolean }) {
  const stop = STAGGER_STOPS.reduce<number>((best, v, i) => (Math.abs(v - value) < Math.abs(STAGGER_STOPS[best] - value) ? i : best), 0);
  const pct = Math.round(value * 100);
  return (
    <StepSlider
      label={labelled ? "Stagger" : "Stagger grouped actions"}
      bare={!labelled}
      stops={STAGGER_STOPS.length}
      value={stop}
      onChange={(i) => onChange(STAGGER_STOPS[i])}
      valueText={pct === 0 ? "All at the same time" : pct === 100 ? "One after another" : `Each starts ${pct}% into the one before`}
      icon={CONCEPT_ICON.speed}
      variant="timeline"
      slim
      after={<span className="replay-speed-value">{pct}%</span>}
    />
  );
}

/** One beat of several played together: the map before and after it, what it did, how long it takes, and when it
 * starts (ms from the start of the group). */
export interface StepPart {
  before: Board;
  after: Board;
  action: Action | null;
  timing: Timing;
  offset: number;
}

/** A step being animated: the map before it, what it did, and how far along it is (ms). */
export interface StepAnimation {
  before: Board;
  action: Action | null;
  timing: Timing;
  elapsed: number;
  /** Several beats played together, each on its own clock (`timing` then spans them all). */
  parts?: StepPart[];
}

/** Beats `from` (not included) to `to` played together, each starting `stagger` of the one before's time after it, and
 * when the stages of the whole end (the last of each). */
function runParts(boards: (i: number) => Board, steps: Beat["step"][], all: Frame[], kinds: StepKinds, labelled: ReadonlySet<number>, from: number, to: number, speed: number, stagger: number): { parts: StepPart[]; timing: Timing } {
  const parts: StepPart[] = [];
  let offset = 0;
  for (let k = from + 1; k <= to; k++) {
    const before = boards(k - 1);
    const after = boards(k);
    const action = stepAction(steps, all, k, kinds);
    const t = timing(before, after, action, !steps[k]?.actor, speed, labelled.has(k));
    parts.push({ before, after, action, timing: t, offset });
    offset += t.total * Math.max(0, Math.min(1, stagger));
  }
  const last = (stage: (t: Timing) => number) => Math.max(0, ...parts.map((p) => p.offset + stage(p.timing)));
  return { parts, timing: { move: last((t) => t.move), act: last((t) => t.act), fade: last((t) => t.fade), total: last((t) => t.total) } };
}

function timing(before: Board, after: Board, action: Action | null, phaseStart: boolean, speed: number, labelled = false): Timing {
  const was = new Map(before.pieces.map((p) => [p.id, p]));
  const now = new Set(after.pieces.map((p) => p.id));
  let tiles = 0;
  let fades = before.pieces.some((q) => !q.down && !now.has(q.id)); // someone left the map
  for (const p of after.pieces) {
    const q = was.get(p.id);
    if (!q) fades ||= !p.down; // someone arrived
    else {
      tiles = Math.max(tiles, Math.abs(p.x - q.x) + Math.abs(p.y - q.y));
      fades ||= p.down !== q.down; // someone fell (or, played backwards, got up again)
    }
  }
  const scale = 1 / speed;
  const move = tiles ? Math.min(MOVE_MS.most, MOVE_MS.base + MOVE_MS.tile * tiles) * scale : 0;
  const act = move + ((action && action.kind !== "none") || labelled ? ACT_MS * scale : 0);
  const fade = act + (fades ? FADE_MS * scale : 0);
  return { move, act, fade, total: fade + (phaseStart ? PHASE_HOLD_MS : HOLD_MS) * scale };
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** A Divine Pulse being rewound: the map before each undone step, the one after the last, and how long each takes. */
interface RewindPlan {
  boards: Board[];
  timings: Timing[];
  total: number;
}

function rewindPlan(battle: Battle, chron: Chronicle, index: number, speed: number): RewindPlan {
  const { beats } = chron;
  const beat = beats[index];
  const steps = beats.map((b) => b.step);
  const all = beats.map((b) => b.frame);
  const kinds = actionKinds(chron.items);
  const labelled = actingBeats(chron.items);
  // The actions it undoes: the beats played forward just before it whose frames it rewinds through, last first (the
  // still steps that playing forward skips are skipped here too).
  const undone = new Set(beat.undo.slice(0, -1));
  const forward: number[] = [];
  for (let j = index - 1; j >= 0 && beats[j].pulse === null && undone.has(beats[j].frame); j--) forward.push(j);
  const frames = [...forward.map((j) => beats[j].frame), beat.undo[beat.undo.length - 1]];
  const boards = frames.map((f) => boardAt(battle, f));
  // Each played backwards, from its own map to the one before it, at twice the speed it played forward.
  const timings = forward.map((j, i) =>
    timing(boards[i], boards[i + 1], stepAction(steps, all, j, kinds), !steps[j]?.actor, speed * REWIND_SPEED, labelled.has(j)),
  );
  const run = timings.reduce((n, t) => n + t.total, 0);
  return { boards, timings, total: (REWIND_IN_MS + REWIND_OUT_MS) / speed + run };
}

/** A rewind `elapsed` ms in: the map to show, the undone step moving on it (if one is), and how visible the badge is (0-1). */
function rewindAt(plan: RewindPlan, elapsed: number, speed: number): { board: Board; animation: StepAnimation | null; badge: number } {
  const intro = REWIND_IN_MS / speed;
  const outro = REWIND_OUT_MS / speed;
  const ease = (k: number) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, k)))) / 2;
  const badge = elapsed < intro ? ease(elapsed / intro) : elapsed > plan.total - outro ? 1 - ease((elapsed - (plan.total - outro)) / outro) : 1;
  let t = elapsed - intro;
  for (let i = 0; t >= 0 && i < plan.timings.length; i++) {
    if (t < plan.timings[i].total) return { board: plan.boards[i + 1], animation: { before: plan.boards[i], action: null, timing: plan.timings[i], elapsed: t }, badge };
    t -= plan.timings[i].total;
  }
  return { board: plan.boards[t < 0 ? 0 : plan.boards.length - 1], animation: null, badge };
}

/** A Divine Pulse being played: how visible the rewind indicator in the middle of the map is (0-1), how far into the
 * rewind it is (ms), and how many steps it undoes. */
export interface Rewind {
  badge: number;
  elapsed: number;
  steps: number;
}

/** The game's icons for the names on the map's labels. */
/** How visible the condensed log's rows of a beat being animated are (0-1): they fade in as its action plays and hold to its end. */
export function labelOpacity(animation: StepAnimation | null): number {
  if (!animation) return 1;
  const { timing: t, elapsed } = animation;
  return Math.max(0, Math.min(1, (elapsed - t.move) / Math.max(120, (t.act - t.move) * 0.4)));
}

/** How long each beat takes when played (ms), at `speed`: its animation, or the hold of a beat with none to play. */
export function beatDurations(battle: Battle, chron: Chronicle, speed: number, group = true, stagger = DEFAULT_STAGGER): number[] {
  const { beats } = chron;
  const steps = beats.map((b) => b.step);
  const all = beats.map((b) => b.frame);
  const kinds = actionKinds(chron.items);
  const labelled = actingBeats(chron.items);
  const boards = all.map((f) => boardAt(battle, f));
  const runs = beatRuns(chron, group);
  return beats.map((beat, i) => {
    if (beat.pulse !== null) return rewindPlan(battle, chron, i, speed).total;
    if (i === 0) return PHASE_HOLD_MS / speed;
    if (runs.end[i] !== i) return 0; // played with the last beat of its run
    return runParts((k) => boards[k], steps, all, kinds, labelled, runs.from[i], i, speed, stagger).timing.total;
  });
}

/** The runs of beats played together (moveRuns.ts) in a chronicle; with `group` off, every beat on its own. */
export function beatRuns(chron: Chronicle, group = true): MoveRuns {
  if (!group) return { end: chron.beats.map((_, i) => i), from: chron.beats.map((_, i) => Math.max(0, i - 1)) };
  return actionRuns(chron.beats, actionKinds(chron.items));
}

/** Beat `to`'s action, played from beat `from`: the actions of the beats between, played together with it, go with it. */
export function runAction(steps: Beat["step"][], all: Frame[], kinds: StepKinds, from: number, to: number): Action | null {
  const action = stepAction(steps, all, to, kinds);
  if (!action || to - from < 2) return action;
  const earlier: Action[] = [];
  for (let k = from + 1; k < to; k++) {
    const a = stepAction(steps, all, k, kinds);
    if (a) earlier.push(a);
  }
  return { ...action, with: earlier };
}

/** The tiles every unit that acted from beat `from` (not included) to beat `to` stood on before and after it. */
function spanFocus(battle: Battle, steps: Beat["step"][], all: Frame[], kinds: StepKinds, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = Math.max(0, from + 1); k <= to; k++) out.push(...followed({ cursor: null, action: stepAction(steps, all, k, kinds), board: boardAt(battle, all[k]) }));
  return out;
}

/** The tiles a camera keeps in view at each beat: the units acting in it (a beat with none keeps the one before's). */
export function beatFocus(battle: Battle, chron: Chronicle, group = true): [number, number][][] {
  const { beats } = chron;
  const steps = beats.map((b) => b.step);
  const all = beats.map((b) => b.frame);
  const kinds = actionKinds(chron.items);
  const runs = beatRuns(chron, group);
  let last: [number, number][] = [];
  return beats.map((_, i) => {
    // The last move of a run keeps all of its moves in view, from where each started to where it ended.
    const follow = spanFocus(battle, steps, all, kinds, i === 0 ? -1 : runs.from[i], i);
    if (follow.length) last = follow;
    return last;
  });
}

export interface ReplayOptions {
  /** Play at this speed rather than the one set in Settings. */
  speed?: number;
  /** Play grouped actions together (or not) rather than as Settings says. */
  group?: boolean;
  /** How staggered grouped actions are (0 all at once, 1 one after another) rather than as Settings says. */
  stagger?: number;
  /** The caller moves the replay with `pose` (an export's own clock); it never plays on by itself. */
  manual?: boolean;
  /** The battle's bookmarks as they are now (the battle keeps those it was read with). */
  bookmarks?: readonly { key: string }[];
}

export function useReplay(battle: Battle, chron: Chronicle, options: ReplayOptions = {}) {
  const nav = useContext(BattleNavContext);
  const asked = Number(options.speed ?? nav?.replaySpeed);
  const speed = asked > 0 && Number.isFinite(asked) ? asked : 1;
  const manual = !!options.manual;
  const { beats, pulses } = chron;
  const steps = useMemo(() => beats.map((b) => b.step), [beats]);
  const all = useMemo(() => beats.map((b) => b.frame), [beats]);
  const kinds = useMemo(() => actionKinds(chron.items), [chron]);
  const acting = useMemo(() => actingBeats(chron.items), [chron]);
  const group = options.group ?? nav?.groupActions !== false;
  const stagger = options.stagger ?? nav?.actionStagger ?? DEFAULT_STAGGER;
  const runs = useMemo(() => beatRuns(chron, group), [chron, group]);
  const turns = useMemo(() => turnStarts(steps), [steps]);
  // The beat shown (an index into beats), or null for where things stand now.
  const [position, setAt] = useState<number | null>(null);
  const at = position !== null && position >= beats.length ? null : position;
  const [playing, setPlaying] = useState(false);
  // The beat being animated, the beat it plays from (the one before, or before a run of moves), when it started
  // (performance.now()), and how far along it is.
  const [animating, setAnimating] = useState<{ step: number; from: number; start: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  // Bumped when the timeline is sent to a step on purpose (a log row picked): its thumb glides there rather than jumping.
  const [seeks, setSeeks] = useState(0);

  const boardOf = (i: number | null): Board => (i === null ? boardNow(battle) : boardAt(battle, all[i] ?? (new Map() as Frame)));
  const board = useMemo(() => boardOf(at), [battle, all, at]); // eslint-disable-line react-hooks/exhaustive-deps
  const action = useMemo(() => (at === null ? null : runAction(steps, all, kinds, runs.from[at] ?? at - 1, at)), [steps, all, at, kinds, runs]);
  const current = at === null ? null : beats[at];
  const running = animating !== null && at !== null && animating.step === at;
  const plan = useMemo(() => (running && at !== null && current && current.pulse !== null ? rewindPlan(battle, chron, at, speed) : null), [running, at, current, battle, chron, speed]);
  const anim = useMemo(() => {
    if (!running || at === null || at === 0 || plan) return null;
    const from = animating?.from ?? at - 1;
    const before = boardOf(from);
    if (at - from < 2) return { before, action, timing: timing(before, board, action, !steps[at]?.actor, speed, acting.has(at)) };
    // A run played together: each of its beats on its own clock, staggered.
    const { parts, timing: whole } = runParts((k) => (k === at ? board : boardOf(k)), steps, all, kinds, acting, from, at, speed, stagger);
    return { before, action, timing: whole, parts };
  }, [running, at, board, action, speed, stagger, plan, acting, animating?.from]); // eslint-disable-line react-hooks/exhaustive-deps
  // How long the beat being animated takes (null: nothing to animate).
  const total = plan ? plan.total : anim ? anim.timing.total : null;

  /** Show beat i, animated from the beat shown now; in a run of moves, on to its last, all of them played at once. Past
   * the last beat: back to now. */
  const advance = (i: number) => {
    if (i >= beats.length) {
      setPlaying(false);
      setAnimating(null);
      setAt(null);
      return;
    }
    const to = runs.end[i];
    const from = at !== null && at < to ? at : to - 1;
    setAt(to);
    setElapsed(0);
    setAnimating(reducedMotion() ? null : { step: to, from, start: performance.now() });
  };
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const playingRef = useRef(playing);
  playingRef.current = playing;

  // How long the camera pans to a beat before it plays (the map's camera says, through waitForPan, as it moves there).
  const panWait = useRef<{ beat: number | null; ms: number }>({ beat: null, ms: 0 });
  const waitFor = (beat: number | null) => (panWait.current.beat === beat ? panWait.current.ms : 0);

  // The clock of the beat being animated, which starts once the camera is there; while playing, on to the next beat
  // once it's done.
  useEffect(() => {
    if (manual || !animating || total === null) return;
    let frame = 0;
    const tick = (now: number) => {
      const t = now - animating.start - waitFor(animating.step);
      if (t < total) {
        setElapsed(Math.max(0, t));
        frame = requestAnimationFrame(tick);
      } else if (playingRef.current) advanceRef.current(animating.step + 1);
      else setAnimating(null);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animating, total]);

  // Playing a beat with nothing to animate (the first, or with reduced motion): hold it a moment, then go on.
  useEffect(() => {
    if (manual || !playing || total !== null || at === null) return;
    const timer = window.setTimeout(() => advanceRef.current(at + 1), PHASE_HOLD_MS / speed + waitFor(at));
    return () => window.clearTimeout(timer);
  }, [playing, total, at, speed]);

  const go = (i: number | null) => {
    setPlaying(false);
    setAnimating(null);
    setAt(i === null || i >= beats.length ? null : Math.max(0, i));
  };
  /** Shows beat i `elapsed` ms into its animation (a manual replay's clock). */
  const pose = (i: number, elapsed: number) => {
    const shown = Math.max(0, Math.min(beats.length - 1, i));
    setPlaying(false);
    setAt(shown);
    setAnimating({ step: shown, from: runs.from[shown], start: 0 });
    setElapsed(elapsed);
  };
  const seek = (i: number) => {
    go(i);
    setSeeks((n) => n + 1);
  };
  const next = () => {
    setPlaying(false);
    if (at !== null) advance(at + 1);
  };
  const play = () => {
    if (!beats.length) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (at === null) {
      setAnimating(null);
      setAt(0);
    } else if (!animating) advance(at + 1);
    setPlaying(true);
  };
  /** "Turn 3 · Player phase" for the step shown or, once finished, the final recorded turn/phase. */
  const final = steps.at(-1);
  const lastPhase = [...battle.log].reverse().find((entry) => entry.turn === battle.turn && entry.phase !== null && entry.phase !== undefined)?.phase;
  const finalPhase = lastPhase ?? final?.phase;
  const finalLabel = battle.turn !== null
    ? `Turn ${battle.turn}${finalPhase === undefined ? "" : ` · ${PHASE[finalPhase] ?? "Other Phase"}`}`
    : final ? stepLabel(final) : "At the end";
  const label = at === null ? (battle.active ? "Now" : finalLabel) : current && current.pulse !== null ? `Divine Pulse ${current.pulse + 1} · Turn ${steps[at].turn}` : stepLabel(steps[at]);
  const detail = at === null ? `${plural(steps.length, "step")} to replay` : `step ${at + 1} of ${steps.length}`;
  const army = at === null ? (battle.active || finalPhase === undefined ? "now" : phaseArmy(finalPhase)) : phaseArmy(steps[at].phase);
  // The turn counter's parts: the turn of how many, the phase, and the step of how many (the last ones once finished).
  const turnCount = Math.max(battle.turn ?? 0, final?.turn ?? 0);
  const counter: TurnCounter = {
    now: at === null && battle.active,
    pulse: at !== null && current?.pulse != null ? current.pulse + 1 : null,
    turn: at !== null ? steps[at].turn : (battle.turn ?? final?.turn ?? null),
    turns: turnCount || null,
    phase: at !== null ? (PHASE[steps[at].phase] ?? "Other Phase") : finalPhase === undefined ? null : (PHASE[finalPhase] ?? "Other Phase"),
    step: at !== null ? at + 1 : steps.length,
    steps: steps.length,
  };
  const cursor = at === null && battle.active && battle.cursor ? battle.cursor : null;
  // A Divine Pulse being played shows the map as it is undone, and the badge; any other beat, its own animation.
  const rewinding = plan ? rewindAt(plan, elapsed, speed) : null;
  const animation: StepAnimation | null = rewinding ? rewinding.animation : anim ? { ...anim, elapsed } : null;
  const rewind: Rewind | null = rewinding && plan ? { badge: rewinding.badge, elapsed, steps: plan.timings.length } : null;
  // The logs show a run played together beat by beat, as each one's part plays: up to the last part begun, each beat's
  // rows fading in as its own action does (a single beat: as its action plays).
  const fades = new Map<number, number>();
  let logged = at;
  if (at !== null && animation?.parts) {
    const from = animating?.from ?? at - 1;
    logged = from;
    animation.parts.forEach((part, i) => {
      const elapsedThere = animation.elapsed - part.offset;
      if (elapsedThere >= 0) logged = from + 1 + i;
      fades.set(from + 1 + i, labelOpacity({ ...animation, timing: part.timing, elapsed: elapsedThere }));
    });
  } else if (at !== null) fades.set(at, labelOpacity(animation));
  const condensedFade = (beat: number) => fades.get(beat) ?? 1;
  // The condensed log: the newest actions up to the beat shown (none before the first step, or while a Divine Pulse plays).
  const condensed = useMemo<CondensedEntry[]>(
    () => (logged === null || logged < 0 || beats[at ?? logged]?.pulse != null ? [] : condensedEntries(chron.log, logged, CONDENSED_KEEP)),
    [chron, beats, at, logged],
  );
  // What the camera keeps in view: the action, or every move of a run played together.
  const span = at === null ? null : running && animating ? animating.from : runs.from[at];
  const follow = useMemo<[number, number][]>(
    () => (cursor ? [cursor] : at !== null && span !== null && span < at - 1 ? spanFocus(battle, steps, all, kinds, span, at) : followed({ cursor, action, board })),
    [cursor, at, span, battle, steps, all, kinds, action, board],
  );
  /** The map's camera, at a new beat (or now): it pans there for `ms` (0: it stayed put), and the beat plays after. */
  const waitForPan = (ms: number) => {
    panWait.current = { beat: at, ms };
  };
  // The moments worth jumping to (replayMoments.ts): falls, level-ups, Divine Pulses and bookmarks.
  const bookmarked = options.bookmarks ?? battle.bookmarks;
  const moments = useMemo(
    () => replayMoments(chron.items, beats, new Set((bookmarked ?? []).map((b) => b.key))),
    [chron, beats, bookmarked],
  );
  return { follow, waitForPan, steps, beats, pulses, turns, moments, at, playing, board: rewinding ? rewinding.board : board, action, animation, rewind, condensed, condensedFade, logged, cursor, go, seek, seeks, next, play, pose, label, detail, army, counter };
}

export type Replay = ReturnType<typeof useReplay>;

/** The replay beat a log row happened at (null: it has none). */
export function beatOf(item: Item): number | null {
  return item.beats?.[0] ?? item.beat ?? null;
}

/** The key numbers and outlook as they stood at the beat shown (the battle's own when showing now). */
export function replayStats(battle: Battle, replay: Replay, seconds: number): { numbers: KeyNumber[]; chance: number | null; at: number | null } {
  const { at, steps, board, beats, pulses } = replay;
  // Finished battles have no live outlook. Their final trend point is the outlook at the end of playback.
  const now = battle.outlook?.chance ?? battle.trend.at(-1)?.chance ?? null;
  if (at === null) return { numbers: keyNumbers(battle, seconds), chance: now, at: null };
  const step = steps[at];
  const t = beats[at].t;
  const mine = board.pieces.filter((p) => p.army);
  const onMap = mine.filter((p) => !p.down).length;
  const byTeam = new Map<Team, TeamCount>();
  for (const p of board.pieces) {
    if (p.object) continue;
    const team: Team = p.army ? "player" : p.sprite.side === "object" ? "enemy" : p.sprite.side;
    const c = byTeam.get(team) ?? { team, now: 0, of: 0 };
    c.of += 1;
    if (!p.down) c.now += 1;
    byTeam.set(team, c);
  }
  const teams = (["player", "ally", "enemy", "third"] as Team[]).flatMap((team) => byTeam.get(team) ?? []);
  const hps = mine.map((p) => (p.hp === null || !p.max ? null : [p.hp, p.max] as const));
  const army = hps.length && hps.every((h) => h !== null) ? hpShare(hps.reduce((n, h) => n + h![0], 0), hps.reduce((n, h) => n + h![1], 0)) : null;
  const usedBy = pulses.filter((p) => p.t <= t).length;
  const point = [...battle.trend].reverse().find((p) => p.t <= t) ?? battle.trend[0];
  const numbers: KeyNumber[] = [
    { label: "Time", value: clock(t), title: "Time in battle at this step" },
    { label: "Turn", value: String(step.turn) },
    { label: "Units", value: `${onMap}/${mine.length}`, title: mine.length - onMap ? `${mine.length - onMap} left the battle` : "Your units on the map", tone: mine.length - onMap ? "bad" : undefined },
  ];
  if (army !== null) numbers.push({ label: "HP", value: `${Math.round(army * 100)}%` });
  const onTheMap = teamNumber(teams);
  if (onTheMap) numbers.push(onTheMap);
  const charges = battle.divine_pulse_charges;
  numbers.push({
    label: "Divine Pulse",
    value: String(charges !== null ? charges + (pulses.length - usedBy) : usedBy),
    suffix: charges !== null ? "left" : "used",
  });
  const chance = point ? point.chance : now;
  if (chance !== null) numbers.push({ label: "Outlook", value: `${Math.round(chance * 100)}%`, title: "Estimated chance of winning at this step" });
  return { numbers, chance, at: t };
}

/** The tiles a camera keeps in view: the game's cursor live; in a replay, the units acting in the step; otherwise
 * the map's centre when no action is selected. */
export function followed({ cursor, action, board }: { cursor: [number, number] | null; action: Action | null; board: Board }): [number, number][] {
  if (cursor) return [cursor];
  const actor = action ? board.pieces.find((p) => p.id === action.actor) : undefined;
  const aimed = action?.target ? board.pieces.find((p) => p.id === action.target) : undefined;
  if (actor) return [[actor.x, actor.y], ...(action?.from ? [action.from] : []), ...(aimed ? [[aimed.x, aimed.y] as [number, number]] : [])];
  return [];
}


/** The icon the moments' menu wears: the kind picked. */
const MOMENT_ICON = { all: CONCEPT_ICON.moments, fall: CONCEPT_ICON.fell, level: CONCEPT_ICON.levelUp, pulse: CONCEPT_ICON.pulse, bookmark: CONCEPT_ICON.star } as const;

/** What the turn counter says: the turn of how many, the phase, and the step of how many (or a Divine Pulse's number). */
export interface TurnCounter {
  /** The live battle, not a step of its replay. */
  now: boolean;
  /** The Divine Pulse being played (1-based), if one is. */
  pulse: number | null;
  turn: number | null;
  turns: number | null;
  phase: string | null;
  step: number;
  steps: number;
}

/** The army whose phase a step fell in, for the colour of its banner. */

/** The replay under the map: the buttons, and a timeline from the start (left) to now (right) with a notch per beat
 * (taller at each new turn, coloured by the phase's army). */
export function ReplayBar({ replay: r }: { replay: Replay }) {
  const { steps, beats, turns, moments, at, playing, go } = r;
  const notches = useMemo(() => {
    const starts = new Set(turns.map((t) => t.index));
    const marked = new Map<number, string>();
    for (const m of moments) if (m.kind === "fall" || m.kind === "level") marked.set(m.beat, `${marked.get(m.beat) ?? ""} ${m.kind}`);
    return steps.map((s, i) => ({ at: i, className: `${phaseArmy(s.phase)}${starts.has(i) ? " major" : ""}${beats[i].pulse !== null ? " pulse" : ""}${marked.get(i) ?? ""}` }));
  }, [steps, beats, turns, moments]);
  const end = steps.length;
  // The previous and next moment of the kind picked (kept between visits), also on [ and ].
  const [picked, setPicked] = useKept("divine-pulse-replay-moments", readKeptName);
  const filter = momentFilter(picked);
  const kinds = useMemo(() => kindsOf(filter), [filter]);
  const before = stepMoment(moments, at, end, -1, kinds);
  const after = stepMoment(moments, at, end, 1, kinds);
  const jump = (m: Moment | null) => {
    if (!m) return false;
    go(m.beat);
  };
  usePageKeys({ "[": () => jump(before), "]": () => jump(after) }, moments.length > 0);
  const titled = (which: string, m: Moment | null) =>
    m ? `${which}: ${m.text}${steps[m.beat]?.turn != null ? ` (turn ${steps[m.beat].turn})` : ""}` : `No ${which.toLowerCase()} ${filter === "all" ? "moment" : MOMENT_NAME[filter].toLowerCase().replace(/s$/, "")}`;
  const target = at ?? end;
  // After a seek (a log row picked) the thumb glides from where it was to the new step, rather than jumping.
  const [glide, setGlide] = useState<number | null>(null);
  const shown = useRef(target);
  const seen = useRef(r.seeks);
  useEffect(() => {
    if (seen.current === r.seeks) {
      shown.current = target;
      return;
    }
    seen.current = r.seeks;
    const from = shown.current;
    const start = performance.now();
    const ms = 480;
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const value = from + (target - from) * (1 - Math.cos(Math.PI * k)) / 2;
      shown.current = value;
      if (k < 1) {
        setGlide(value);
        frame = requestAnimationFrame(tick);
      } else setGlide(null);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      setGlide(null);
    };
  }, [r.seeks, target]);
  if (!steps.length) return null;
  return (
    <div className="replay-bar" role="group" aria-label="Replay the battle">
      <div className="replay-buttons">
        <IconButton icon={CONCEPT_ICON.first} onClick={() => go(0)} disabled={at === 0} label="To the beginning" className="replay-btn" />
        {moments.length > 0 && <IconButton icon={CONCEPT_ICON.jumpBack} onClick={() => jump(before)} disabled={!before} label={`${titled("Previous", before)} ([)`} className="replay-btn" />}
        <IconButton icon={CONCEPT_ICON.prev} onClick={() => go((at ?? end) - 1)} disabled={at === 0} label="Previous step" className="replay-btn" />
        <IconButton icon={playing ? CONCEPT_ICON.pause : CONCEPT_ICON.play} primary onClick={r.play} pressed={playing} label={playing ? "Pause" : "Play"} className="replay-btn" />
        <IconButton icon={CONCEPT_ICON.next} onClick={r.next} disabled={at === null} label="Next step" className="replay-btn" />
        {moments.length > 0 && <IconButton icon={CONCEPT_ICON.jumpOn} onClick={() => jump(after)} disabled={!after} label={`${titled("Next", after)} (])`} className="replay-btn" />}
        <IconButton icon={CONCEPT_ICON.last} onClick={() => go(null)} disabled={at === null} label="To the end" className="replay-btn" />
      </div>
      <NotchedRange
        className="replay-timeline"
        variant="timeline"
        min={0}
        max={end}
        value={glide ?? target}
        step={glide === null ? 1 : "any"}
        onChange={(v) => go(v)}
        notches={notches}
        label="Step of the battle"
        valueText={`${r.label}, ${r.detail}`}
      />
      {moments.length > 0 && (
        <IconSelect icon={MOMENT_ICON[filter]} label="Moments to jump to" value={filter} onChange={setPicked} className="replay-moments">
          <option value="all">All moments</option>
          {MOMENT_KINDS.filter((k) => k === filter || moments.some((m) => m.kind === k)).map((k) => <option key={k} value={k}>{MOMENT_NAME[k]}</option>)}
        </IconSelect>
      )}
    </div>
  );
}

/** The turn counter: the step shown as "Turn 3/12 · Player Phase · Step 45/69", in a pill like the log's number chips,
 * its phase mark in the army's colour (blue player, red enemy, green ally, yellow third army, purple now). `size` scales it (1: as is). */
export function ReplayBanner({ replay: r, size = 1, className, showTurn = true, showPhase = true, showStep = true }: { replay: Replay; size?: number; className?: string; showTurn?: boolean; showPhase?: boolean; showStep?: boolean }) {
  if (!r.steps.length) return null;
  const c = r.counter;
  const of = (n: number | null, total: number | null) => (n === null ? null : total ? `${n}/${total}` : String(n));
  const turn = of(c.turn, c.turns);
  return (
    <p className={`replay-banner ${r.army}${className ? ` ${className}` : ""}`} aria-live="polite" style={overlaySizeStyle(size)}>
      <span className="replay-banner-mark" aria-hidden>
        <Icon name={c.pulse !== null ? CONCEPT_ICON.pulse : CONCEPT_ICON.phase} />
      </span>
      {c.now && <span className="replay-banner-part"><b>Now</b></span>}
      {c.pulse !== null && <span className="replay-banner-part"><span className="replay-banner-key">Divine Pulse</span> <b>{c.pulse}</b></span>}
      {showTurn && turn && <span className="replay-banner-part"><span className="replay-banner-key">Turn</span> <b>{turn}</b></span>}
      {showPhase && c.phase && c.pulse === null && <span className="replay-banner-part replay-banner-phase">{c.phase}</span>}
      {showStep && !c.now && <span className="replay-banner-part"><span className="replay-banner-key">Step</span> <b>{`${c.step}/${c.steps}`}</b></span>}
    </p>
  );
}
