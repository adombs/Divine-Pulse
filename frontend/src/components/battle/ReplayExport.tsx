/**
 * Export a battle's replay as an MP4 video (the battle page's header, beside Copy Summary). A window previews the video
 * as it will be: a title strip, the map with the turn in its corner (no legend), and the log as a list beside it
 * (16:9, 1.91:1) or under it (9:16, 4:5), the log showing what has happened up to the step on the map. Beside the preview:
 * the aspect ratio (16:9, 1.91:1, 9:16 or 4:5), the turns to cover, the replay's own speed, camera and zoom (the map's controls), the battle theme
 * to play under it (music.ts), and the video's resolution, frame rate and quality.
 *
 * The preview and the video run on one clock (ms into the video): each moment poses the replay (`useReplay`'s manual
 * mode) at a beat and how far into it, and the camera is worked out from the same moment, so the video is the preview
 * frame for frame. Exporting draws each frame of the preview (snapshot.ts) and encodes it (video.ts).
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./replay-export.css";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Battle, RunRoute, Unit } from "../../api";
import { clock } from "../../format";
import { Icon, IconButton } from "../Icon";
import { PLATFORM } from "../../platform";
import { Modal } from "../Modal";
import { ExportActions, type ExportStatus } from "../ExportActions";
import { NotchedRange, RangeSlider } from "../Slider";
import { Segmented } from "../ui";
import { StepSlider } from "../Slider";
import { placeOverlay, setCounterEnabled, type Corner, type Overlay, MAX_CONDENSED_LINES, type VideoLogOptions } from "../../exporting/videoLog";
import { AnnotationToggles, CornerPicker, CounterFields, LayoutSection, SizeSlider, ZeroCounts } from "./OverlaySettings";
import { isPostTimeskip } from "../../portraits";
import { useReplayAudio } from "../../exporting/useReplayAudio";
import { snapshotter, type Layer } from "../../exporting/snapshot";
import { savesNatively, saveFiles, safeFilename } from "../../exporting/save";
import { Cancelled, canEncode, encodeVideo, type VideoQuality } from "../../exporting/video";
import { sceneAt, type Segment } from "../../exporting/teamPages";
import { customSoundtrack, defaultTheme, loadCustomAudio, loadMusic, mixedSoundtrack, recording, releaseCustomAudio, soundtrack, THEME_GROUPS, type CustomAudio, type Music, type Theme, type Version } from "../../exporting/music";
import { CameraMode, CameraModeSwitch, framed, PanSensitivitySlider, panMs, PanSpeedSlider, ZOOM_TILES, ZoomSlider, ZoomValue, zoomText } from "./camera";
import { chronicle, type Chronicle, finalChronicle } from "./chronicle";
import { hasMap, phaseArmy } from "./map";
import { type Zoom } from "./Minimap";
import { BattleNavContext, useBattleNav } from "./parts";
import { type MapLook, UNIT_LOOKS } from "./mapIcons";
import { beatDurations, beatFocus, ReplaySpeedSlider, StaggerSlider, useReplay } from "./replay";
import { battleName } from "./scenarios";
import { api } from "../../api";
import { END_HOLD_MS, loadOptions, loadOrientation, logBeside, OPTIONS_KEY, ORIENTATION_KEY, QUALITIES, RESOLUTIONS, STAGE, type Orientation, type VideoOptions, type VideoReplayOptions } from "./replayExportOptions";
import { centre, easeInOut, fitView, stageLayout, TITLE_H, viewAround, viewSize, type Moment } from "./replayStageLayout";
import { ExportTabs, ReplayStage, ScaledStage } from "./ReplayStage";
import { sanitizeRules, type Rule } from "../../ruleset";
import { RulesetPageSection, RulesetPageView as RulesetPageViewPlain, useRulesetPage, type RulesetPageOptions } from "./RulesetPage";
import { TeamPagesSection, TeamPageView as TeamPageViewPlain, useTeamPages, type PageFrame, type TeamPage, type TeamPagesOptions } from "./TeamPages";

/** No rules (one array, so the views it is passed to keep still). */
const NO_RULES: Rule[] = [];

/** A page's view is redrawn only when its page changes, not with every frame of the preview's clock. */
const TeamPageView = memo(TeamPageViewPlain);
const RulesetPageView = memo(RulesetPageViewPlain);


/** A video frame's two layers (snapshot.ts `Layer`). The chrome: the title, the log and the map's frame, without the
 * map or anything over it. The map: the map with its rewind badge, over a see-through frame. */
const CHROME_LAYER: Layer = { hide: [".replay-stage-map .minimap", ".replay-stage-overlays"], remove: [".rewind-badge"] };
const MAP_LAYER: Layer = {
  hide: [".replay-stage-title", ".replay-stage-log", ".replay-stage-overlays"],
  styles: "map",
  css: ".replay-stage { background: none !important; box-shadow: none !important; }",
  quick: true,
};
/** What sits in the map's corners (the condensed log, the turn counter, the unit counts): a third layer that changes
 * once a step, like the chrome. */
const OVERLAY_LAYER: Layer = {
  hide: [".replay-stage-title", ".replay-stage-map .minimap", ".replay-stage-log", ".rewind-badge"],
  css: ".replay-stage { background: none !important; box-shadow: none !important; } .replay-stage-map { background: none !important; border-color: transparent !important; }",
};


/** Whether a battle has a replay to export, and if not, why. */
export function replayExportBlocker(battle: Battle, chron: Chronicle): string | null {
  if (!hasMap(battle)) return "No positions were read for this battle, so there's no map to replay";
  if (!chron.beats.length) return "This battle has no steps to replay";
  return null;
}

/** The header button: opens the export window. */
export function ReplayExportButton({ battle, route, runName, part2, history }: {
  battle: Battle;
  route?: RunRoute | null;
  /** The run's name, its roster and battles, for the team pages. */
  runName?: string;
  units: Unit[];
  part2: boolean;
  history: Battle[];
}) {
  const [open, setOpen] = useState(false);
  const chron = useMemo(() => chronicle(battle), [battle]);
  const blocker = replayExportBlocker(battle, chron);
  return (
    <>
      <button
        type="button"
        className="btn small"
        onClick={() => setOpen(true)}
        disabled={!!blocker}
        title={blocker ?? "Save the replay as an MP4 video, to share"}
      >
        <Icon name={CONCEPT_ICON.share} /> Export Video
      </button>
      {open && <ReplayExportDialog battle={battle} chron={chron} route={route ?? null} runName={runName ?? "Divine Pulse"} units={Object.values(battle.roster_snapshot ?? {}).filter((u) => u.on_roster !== false)} part2={battle.roster_snapshot ? isPostTimeskip(Object.values(battle.roster_snapshot)) : part2} history={history} onClose={() => setOpen(false)} />}
    </>
  );
}


/** A stretch of the video: the replay, a team page, or the ruleset page. */
type Part = { kind: "replay" } | { kind: "page"; page: TeamPage } | { kind: "rules" };
/** A picture's id among the documents drawn for the video. */
const pictureId = (part: Part) => (part.kind === "page" ? part.page.id : part.kind);


function ReplayExportDialog({ battle, chron: everything, route, runName, units, part2, history, onClose }: {
  battle: Battle;
  chron: Chronicle;
  route: RunRoute | null;
  runName: string;
  units: Unit[];
  part2: boolean;
  history: Battle[];
  onClose: () => void;
}) {
  const [options, setOptionsState] = useState<VideoOptions>(loadOptions);
  const keep = (next: VideoOptions) => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {
      // Not kept; fine.
    }
    return next;
  };
  const setOption = <K extends keyof VideoOptions>(key: K, value: VideoOptions[K]) => setOptionsState((o) => keep({ ...o, [key]: value }));
  const updateTeam = (patch: Partial<TeamPagesOptions>) => setOptionsState((o) => keep({ ...o, team: { ...o.team, ...patch } }));
  const updateLog = (patch: Partial<VideoLogOptions>) => setOptionsState((o) => keep({ ...o, log: { ...o.log, ...patch } }));
  // Putting something in a corner, or turning it on, puts it last in that corner's stack.
  const placeIn = (which: Overlay, corner: Corner) => setOptionsState((o) => keep({ ...o, log: placeOverlay(o.log, which, corner) }));
  const turnOn = (which: Overlay, on: boolean) =>
    setOptionsState((o) => keep({ ...o, log: on ? { ...placeOverlay(o.log, which, o.log.place[which]), [which]: true } : { ...o.log, [which]: false } }));
  const updateRules = (patch: Partial<RulesetPageOptions>) => setOptionsState((o) => keep({ ...o, rules: { ...o.rules, ...patch } }));
  // The run's ruleset, for its page.
  const [rules, setRules] = useState<Rule[] | null>(null);
  useEffect(() => {
    let live = true;
    api.ruleset(battle.run_id).then((r) => { if (live) setRules(sanitizeRules(r.rules)); }, () => { if (live) setRules([]); });
    return () => { live = false; };
  }, [battle.run_id]);
  const scale = RESOLUTIONS.find(([r]) => r === options.resolution)?.[2] ?? 1.5;
  const fps = options.fps;
  // The battle themes (imported with the game files), and the one to play: the battle's own to begin with.
  const [music, setMusic] = useState<Music | null | undefined>(undefined);
  const [themeId, setThemeId] = useState<string>("");
  // The player's own audio, if they chose a file: decoded once, held for the previews and the export, never kept between sessions.
  const [custom, setCustom] = useState<CustomAudio | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const customRef = useRef<CustomAudio | null>(null);
  customRef.current = custom;
  useEffect(() => () => releaseCustomAudio(customRef.current), []);
  useEffect(() => {
    let live = true;
    void loadMusic().then((m) => {
      if (!live) return;
      setMusic(m);
      if (m) setThemeId(defaultTheme(m, battle.scenario).id);
    });
    return () => {
      live = false;
    };
  }, [battle.scenario]);
  const theme = music?.themes.find((m) => m.id === themeId) ?? null;
  // Thunder needs the game files imported again (older imports only have Rain); the toggle says so when it can't be used.
  const thunderNote = !music?.themes.some((m) => m.thunder)
    ? "Thunder isn't in your game files yet. Reprocess them (Settings > Game files) to add it."
    : theme && !theme.thunder ? "This theme has no Thunder version in your game files." : null;
  /** The version a theme plays in: the chosen one, where the theme has it. */
  const versionOf = (m: Theme): Version => (options.version === "thunder" && m.thunder ? "thunder" : "rain");
  const version: Version = theme ? versionOf(theme) : "rain";
  const track = theme ? recording(theme, version) : null;
  const volume = options.volume / 100;
  const usingCustom = !!custom;
  /** Takes a chosen file: decoded once; if it can't be, the choice before it stays and the reason is shown. */
  const chooseFile = async (file: File) => {
    setReading(true);
    setCustomError(null);
    try {
      const next = await loadCustomAudio(file);
      releaseCustomAudio(customRef.current);
      setCustom(next);

    } catch (error) {
      setCustomError((error as Error).message || "That file couldn't be read as audio.");
    } finally {
      setReading(false);
    }
  };
  /** Lets go of the chosen file and goes back to the battle's own theme. */
  const removeCustom = () => {
    releaseCustomAudio(custom);
    setCustom(null);
    setCustomError(null);

  };
  const [orientation, setOrientationState] = useState<Orientation>(loadOrientation);
  const setOrientation = (o: Orientation) => {
    setOrientationState(o);
    try {
      localStorage.setItem(ORIENTATION_KEY, o);
    } catch {
      // Not kept; fine.
    }
  };
  const [width, height] = STAGE[orientation];
  // The team pages (before and after the replay) fill the frame; their page counts follow its shape.
  const frame = useMemo<PageFrame>(() => ({ width, height, titleH: TITLE_H[orientation], portrait: !logBeside(orientation) }), [width, height, orientation]);
  const team = options.team;
  const pages = useTeamPages({ team, update: updateTeam, units, history, battle, part2, frame });
  const pageRun = useMemo(() => ({ name: runName, route }), [runName, route]);
  const rulesPage = useRulesetPage({ options: options.rules, rules: rules ?? NO_RULES, frame });
  const rulesView = useMemo(() => ({ columns: rulesPage.columns, scale: rulesPage.scale, width: rulesPage.width }), [rulesPage.columns, rulesPage.scale, rulesPage.width]);
  // How the replay plays and the camera pans: the video's own options, kept between exports (not the battle page's).
  const { speed, group, staggered, stagger: staggerShare, panSpeed, panMargin } = options.replay;
  const updateReplay = (patch: Partial<VideoReplayOptions>) => setOptionsState((o) => keep({ ...o, replay: { ...o.replay, ...patch } }));
  // What the video replays: everything that happened, Divine Pulse rewinds included, or only the final timeline.
  const chron = useMemo(() => (options.replay.pulses ? everything : finalChronicle(battle)), [options.replay.pulses, everything, battle]);
  // The video's map draws units as the video's options say, not as the battle page does.
  const nav = useBattleNav();
  const videoNav = useMemo(
    () => ({ ...nav, mapLook: { ...(nav.mapLook ?? { myFaces: "portraits", otherFaces: "portraits" }), mine: options.replay.mine, others: options.replay.others } as MapLook }),
    [nav, options.replay.mine, options.replay.others],
  );
  const setSpeed = (value: number) => updateReplay({ speed: value });
  const setGroup = (value: boolean) => updateReplay({ group: value });
  const setStaggered = (value: boolean) => updateReplay({ staggered: value });
  const setStaggerShare = (value: number) => updateReplay({ stagger: value });
  const setPanSpeed = (value: number) => updateReplay({ panSpeed: value });
  const setPanMargin = (value: number) => updateReplay({ panMargin: value });
  const stagger = staggered ? staggerShare : 0;
  // The camera mode and zoom are kept with the replay options; where a static camera looks is the battle's own.
  const { camera: mode, zoom: level } = options.replay;
  const setModeState = (camera: CameraMode) => updateReplay({ camera });
  const setLevel = (zoom: number) => updateReplay({ zoom });
  // Where a static camera looks (the middle of its view, in tiles).
  const [still, setStill] = useState<[number, number] | null>(null);

  // The turns to cover: from the first step of `from` to the last of `to`.
  const turns = useMemo(() => [...new Set(chron.beats.map((b) => b.step.turn))].sort((a, b) => a - b), [chron.beats]);
  const [from, setFrom] = useState(turns[0] ?? 1);
  const [to, setTo] = useState(turns[turns.length - 1] ?? 1);
  const first = Math.max(0, chron.beats.findIndex((b) => b.step.turn >= from));
  const lastIndex = chron.beats.length - 1 - [...chron.beats].reverse().findIndex((b) => b.step.turn <= to);
  const last = Math.max(first, Math.min(chron.beats.length - 1, lastIndex));

  const replay = useReplay(battle, chron, { speed, group, stagger, manual: true });
  const played = useMemo(() => beatDurations(battle, chron, speed, group, stagger), [battle, chron, speed, group, stagger]);
  const focus = useMemo(() => beatFocus(battle, chron, group), [battle, chron, group]);

  // The camera. Dynamic, it pans to each beat (only as far as it takes to have the units acting in frame, as on the
  // map), and the beat plays once it's there; static, it stays where it was put.
  const { board } = replay;
  const size = viewSize(orientation, options.log.show, ZOOM_TILES[level], board);
  const whole: Zoom = { x0: -0.15, y0: -0.15, w: board.w + 0.3, h: board.h + 0.3 };
  const { views, pans } = useMemo(() => {
    const views: { from: Zoom; to: Zoom }[] = [];
    const pans: number[] = [];
    const tiles = ZOOM_TILES[level];
    let prev: Zoom | null = null;
    for (let i = first; i <= last; i++) {
      // Played with the last move of its run: never on screen.
      if (!played[i] && i !== last && prev) {
        views[i] = { from: prev, to: prev };
        pans[i] = 0;
        continue;
      }
      const follow = focus[i] ?? [];
      const fit = fitView(follow, size, board);
      let to: Zoom;
      if (!tiles) to = whole;
      else if (!follow.length || fit[0] !== size[0] || fit[1] !== size[1]) to = viewAround(centre(follow, board.w, board.h), fit, board) ?? whole;
      else {
        const [w, h] = size;
        const start: [number, number] | null = prev ? [prev.x0 + prev.w / 2 - w / 2, prev.y0 + prev.h / 2 - h / 2] : null;
        const [x0, y0] = framed(start, follow, size, tiles, panMargin, [board.w - w, board.h - h]);
        to = { x0, y0, w, h };
      }
      const moved = !!prev && mode === "dynamic" && (Math.abs(prev.x0 - to.x0) > 0.01 || Math.abs(prev.y0 - to.y0) > 0.01 || Math.abs(prev.w - to.w) > 0.01);
      views[i] = { from: prev ?? to, to };
      pans[i] = moved ? panMs(panSpeed) : 0;
      prev = to;
    }
    return { views, pans };
  }, [first, last, played, focus, size[0], size[1], board.w, board.h, level, mode, panSpeed, panMargin]); // eslint-disable-line react-hooks/exhaustive-deps
  // How long each beat takes in the video: the camera's pan to it, then the beat.
  const durations = useMemo(() => played.map((ms, i) => ms + (pans[i] ?? 0)), [played, pans]);
  // When each beat in the range starts (ms into the video), and how long the video is.
  const { starts, total: replayTotal } = useMemo(() => {
    const out: number[] = [];
    let t = 0;
    for (let i = first; i <= last; i++) {
      out.push(t);
      t += durations[i];
    }
    return { starts: out, total: t + END_HOLD_MS };
  }, [durations, first, last]);
  // The video: the pages before the replay (the ruleset first), the replay, the pages after it (the ruleset last), with
  // a crossfade at each cut (sceneAt).
  const pageMs = options.team.seconds * 1000;
  const rulesAt = rulesPage.enabled ? options.rules.at : null;
  const parts = useMemo<Part[]>(() => [
    ...(rulesAt === "start" ? [{ kind: "rules" } as Part] : []),
    ...pages.start.map((page): Part => ({ kind: "page", page })),
    { kind: "replay" },
    ...pages.end.map((page): Part => ({ kind: "page", page })),
    ...(rulesAt === "end" ? [{ kind: "rules" } as Part] : []),
  ], [pages.start, pages.end, rulesAt]);
  const rulesMs = rulesPage.ms;
  const segments = useMemo<Segment[]>(
    () => parts.map((p, i) => ({ id: `${i}`, ms: p.kind === "page" ? pageMs : p.kind === "rules" ? rulesMs : replayTotal })),
    [parts, pageMs, rulesMs, replayTotal],
  );
  const replayAt = parts.findIndex((p) => p.kind === "replay");
  const lead = segments.slice(0, replayAt).reduce((sum, seg) => sum + seg.ms, 0);
  const total = segments.reduce((sum, seg) => sum + seg.ms, 0);
  /** Where the replay is (ms into it) when the video is `ms` in. */
  const replayTime = (ms: number) => Math.max(0, Math.min(replayTotal, ms - lead));

  const momentAt = (ms: number): Moment => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= ms) lo = mid;
      else hi = mid - 1;
    }
    const beat = first + lo;
    return { beat, elapsed: Math.min(durations[beat], ms - starts[lo]) };
  };

  // The clock: ms into the video, played in the preview (looping) or stepped through frame by frame to export.
  const [t, setT] = useState(0);
  const [moment, setMoment] = useState<Moment>({ beat: first, elapsed: 0 });
  const [playing, setPlaying] = useState(true);
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const working = status.kind === "working";
  const { error: audioError, enableAudio } = useReplayAudio(track, custom, t, playing && !working, total, volume, options.customVolume / 100);
  const seekTo = (ms: number) => {
    const m = momentAt(replayTime(Math.max(0, Math.min(total, ms))));
    setT(Math.max(0, Math.min(total, ms)));
    setMoment(m);
    // The beat plays once the camera has panned to it.
    replay.pose(m.beat, Math.max(0, m.elapsed - (pans[m.beat] ?? 0)));
  };
  const seekRef = useRef(seekTo);
  seekRef.current = seekTo;

  // A new range, speed or pan starts the preview over.
  useEffect(() => {
    seekRef.current(0);
  }, [first, last, speed, group, stagger, panSpeed, panMargin, chron]);

  useEffect(() => {
    if (!playing || working) return;
    let frame = 0;
    let before = performance.now();
    let at = t;
    const tick = (now: number) => {
      at += now - before;
      before = now;
      if (at >= total) at = 0;
      seekRef.current(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // Restarted only when playing starts or stops, or the video's length changes; `t` is where it starts from.
  }, [playing, working, total]); // eslint-disable-line react-hooks/exhaustive-deps

  // The camera, from the moment alone: a dynamic one pans from the view before this beat to its own, then holds.
  const dynamicView = (m: Moment): Zoom => {
    const v = views[m.beat];
    if (!v) return whole;
    const pan = pans[m.beat] ?? 0;
    const k = pan ? easeInOut(m.elapsed / pan) : 1;
    const mix = (a: number, b: number) => a + (b - a) * k;
    return { x0: mix(v.from.x0, v.to.x0), y0: mix(v.from.y0, v.to.y0), w: mix(v.from.w, v.to.w), h: mix(v.from.h, v.to.h) };
  };
  // The team pages over the replay in the preview: a page, or two while they crossfade (the replay beneath).
  const scene = sceneAt(segments, t);
  const layers: { index: number; alpha: number }[] = [];
  {
    const a = parts[scene.a.index];
    const b = scene.b ? parts[scene.b.index] : null;
    if (a.kind !== "replay") layers.push({ index: scene.a.index, alpha: b?.kind === "replay" ? 1 - scene.mix : 1 });
    if (b && b.kind !== "replay") layers.push({ index: scene.b!.index, alpha: scene.mix });
  }
  const dynamic = mode === "static" ? null : dynamicView(moment);
  const zoom = dynamic ? (dynamic.w >= board.w + 0.3 && dynamic.h >= board.h + 0.3 && dynamic.x0 <= -0.15 && dynamic.y0 <= -0.15 ? null : dynamic) : viewAround(still ?? [board.w / 2, board.h / 2], size, board);

  const setMode = (m: CameraMode) => {
    // Static holds where the camera is now.
    if (m === "static") setStill(zoom ? [zoom.x0 + zoom.w / 2, zoom.y0 + zoom.h / 2] : [board.w / 2, board.h / 2]);
    setModeState(m);
  };
  // The camera's view keeps one shape at a zoom level (the whole map's, zoomed out), so the frame is laid out for it.
  const layout = stageLayout(orientation, options.log.show, size[0] / size[1]);
  const stage = useRef<HTMLDivElement>(null);
  // The page being drawn for the video, in a hidden copy of the frame.
  const [raster, setRaster] = useState<Part | null>(null);
  const rasterRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const name = battleName(battle);

  const exportVideo = async () => {
    const out = [Math.round(width * scale), Math.round(height * scale)] as const;
    if (!(await canEncode(out[0], out[1], fps))) {
      setStatus({ kind: "error", message: `This window can't encode MP4 video at ${out[0]} × ${out[1]}${fps === 60 ? " and 60 frames a second" : ""}. Try a lower resolution, or update ${{ macos: "macOS", windows: "Microsoft Edge WebView2", linux: "Divine Pulse" }[PLATFORM]}.` });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setPlaying(false);
    const frames = Math.ceil((total / 1000) * fps);
    setStatus({ kind: "working", done: 0, total: frames, label: theme || usingCustom ? "Preparing the music" : "Making the video" });
    // Each layer is loaded into one image element over and over (snapshot.ts `image`), so no decoded frame is left behind.
    const chromeImg = new Image();
    const mapImg = new Image();
    const condensedImg = new Image();
    const overlays = options.log.condensed || options.log.counter || options.log.counts;
    // Team pages: each is drawn to a picture once (kept as its document while the video is made), and decoded while it is on screen.
    const docs = new Map<string, string>();
    const pageImages = new Map<number, HTMLImageElement>();
    let snap!: Awaited<ReturnType<typeof snapshotter>>;
    const pageImage = async (index: number) => {
      const found = pageImages.get(index);
      if (found) return found;
      const part = parts[index];
      if (part.kind === "replay") throw new Error("Not a page");
      let doc = docs.get(pictureId(part));
      if (!doc) {
        flushSync(() => setRaster(part));
        await new Promise((resolve) => window.setTimeout(resolve, 120)); // sprites and fonts settle
        if (!rasterRef.current) throw new Cancelled();
        doc = await snap.svg(rasterRef.current, width, height, scale);
        docs.set(pictureId(part), doc);
      }
      const img = await snap.image(doc);
      pageImages.set(index, img);
      return img;
    };
    let shown = "";
    let overlayDoc = "";
    try {
      const audio = track && custom && volume > 0 && options.customVolume > 0 ? mixedSoundtrack(track, custom, frames / fps, volume, options.customVolume / 100) : track && volume > 0 ? soundtrack(track, frames / fps, volume) : custom && options.customVolume > 0 ? customSoundtrack(custom, frames / fps, options.customVolume / 100) : null;
      snap = await snapshotter();
      // A frame in two layers: the title and the log (with the map's frame) change once a step, so they're drawn once a
      // step; the map (with its turn banner) is drawn each frame on its own, with only the styles it needs.
      let chrome: { beat: number; img: HTMLImageElement } | null = null;
      let map: { doc: string; img: HTMLImageElement } | null = null;
      let over: HTMLImageElement | null = null;
      const video = await encodeVideo({
        width: out[0],
        height: out[1],
        fps,
        frames,
        quality: options.quality,
        audio,
        signal: controller.signal,
        onProgress: (done) => {
          if (done % 6 === 0 || done === frames) setStatus({ kind: "working", done, total: frames, label: "Making the video" });
        },
        draw: async (i, g) => {
          const ms = (i * 1000) / fps;
          flushSync(() => seekRef.current(ms));
          const el = stage.current;
          if (!el) throw new Cancelled();
          const scene = sceneAt(segments, Math.min(total, ms));
          const a = parts[scene.a.index];
          const b = scene.b ? parts[scene.b.index] : null;
          // What is on the canvas now: a page, the replay, or a crossfade (always redrawn).
          const now = scene.b ? `fade ${i}` : a.kind !== "replay" ? `page ${scene.a.index}` : "replay";
          let changed = now !== shown || !!scene.b;
          shown = now;
          const withReplay = a.kind === "replay" || b?.kind === "replay";
          if (withReplay) {
            const beat = momentAt(replayTime(ms)).beat;
            const newChrome = chrome?.beat !== beat;
            if (newChrome) {
              chrome = { beat, img: await snap.image(await snap.svg(el, width, height, scale, CHROME_LAYER), chromeImg) };

            }
            const nextOverlay = overlays ? await snap.svg(el, width, height, scale, OVERLAY_LAYER) : "";
            const newOverlay = nextOverlay !== overlayDoc;
            if (newOverlay) {
              overlayDoc = nextOverlay;
              over = nextOverlay ? await snap.image(nextOverlay, condensedImg) : null;
            }
            const doc = await snap.svg(el, width, height, scale, MAP_LAYER);
            const newMap = map?.doc !== doc;
            if (newMap) map = { doc, img: await snap.image(doc, mapImg) };
            changed ||= newChrome || newMap || newOverlay;
          }
          if (!changed) return; // a held frame: the canvas still has it
          if (withReplay) {
            g.drawImage(chrome!.img, 0, 0, out[0], out[1]);
            g.drawImage(map!.img, 0, 0, out[0], out[1]);
            if (over) g.drawImage(over, 0, 0, out[0], out[1]);
          }
          // Pages go over the replay (fading out as the replay fades in beneath, in as it fades out), or over each other.
          if (a.kind !== "replay") {
            g.globalAlpha = b?.kind === "replay" ? 1 - scene.mix : 1;
            g.drawImage(await pageImage(scene.a.index), 0, 0, out[0], out[1]);
          }
          if (b && b.kind !== "replay") {
            g.globalAlpha = scene.mix;
            g.drawImage(await pageImage(scene.b!.index), 0, 0, out[0], out[1]);
          }
          g.globalAlpha = 1;
          // Pages behind us are let go.
          for (const [index, img] of pageImages) {
            if (index >= scene.a.index) continue;
            img.removeAttribute("src");
            pageImages.delete(index);
          }
        },
      });
      try {
        const saved = await saveFiles("mp4", [{ name: `${safeFilename(name.title)} replay.mp4`, blob: video.blob }]);
        setStatus(saved ? { kind: "saved", where: saved } : { kind: "idle" });
      } finally {
        // The video may be a temporary file on disk; a browser's download still reads it for a while.
        window.setTimeout(() => void video.release(), savesNatively() ? 0 : 120_000);
      }
    } catch (error) {
      setStatus(error instanceof Cancelled ? { kind: "idle" } : { kind: "error", message: (error as Error).message || "The video couldn't be made." });
    } finally {
      abort.current = null;
      chromeImg.removeAttribute("src");
      mapImg.removeAttribute("src");
      condensedImg.removeAttribute("src");
      for (const img of pageImages.values()) img.removeAttribute("src");
      setRaster(null);
    }
  };

  const notches = useMemo(() => {
    const out: { at: number; className: string }[] = [];
    let turn: number | null = null;
    for (let i = first; i <= last; i++) {
      const step = chron.beats[i].step;
      if (step.turn !== turn) out.push({ at: lead + starts[i - first], className: `${phaseArmy(step.phase)} major` });
      turn = step.turn;
    }
    return out;
  }, [chron.beats, first, last, starts, lead]);

  return (
    <Modal
      open
      wide
      className="replay-export-modal"
      title="Export Video"
      onClose={() => {
        abort.current?.abort();
        onClose();
      }}
    >
      <div className="replay-export">
        {pages.measure}
        {rulesPage.measure}
        {raster && raster.kind !== "replay" && (
          <div className="team-page-raster" aria-hidden>
            {raster.kind === "page"
              ? <TeamPageView ref={rasterRef} page={raster.page} frame={frame} run={pageRun} part2={part2} face={team.face} markFallen={team.markFallen} gear={pages.gear} />
              : <RulesetPageView ref={rasterRef} rules={rules ?? NO_RULES} frame={frame} run={pageRun} page={rulesView} />}
          </div>
        )}
        <ScaledStage
          width={width}
          height={height}
          footer={
              <div className="replay-bar replay-export-transport">
                <div className="replay-buttons">
                  <IconButton icon={playing ? CONCEPT_ICON.pause : CONCEPT_ICON.play} primary pressed={playing} label={playing ? "Pause the preview" : "Play the preview"} onClick={() => { enableAudio(); setPlaying((p) => !p); }} disabled={working} className="replay-btn" />
                </div>
                <NotchedRange
                  className="replay-timeline"
                  variant="timeline"
                  min={0}
                  max={total}
                  step="any"
                  value={t}
                  onChange={(v) => {
                    if (working) return;
                    // Scrubbing pauses the preview; Play goes on from there.
                    setPlaying(false);
                    seekTo(v);
                  }}
                  notches={notches}
                  label="Time in the video"
                  valueText={`${clock(t / 1000)} of ${clock(total / 1000)}`}
                />
                <span className="replay-export-time">
                  {clock(t / 1000)} / {clock(total / 1000)}
                </span>
              </div>
          }
        >
            <BattleNavContext.Provider value={videoNav}>
            <ReplayStage
              ref={stage}
              battle={battle}
              chron={chron}
              replay={replay}
              moment={moment}
              orientation={orientation}
              layout={layout}
              log={options.log}
              route={route}
              zoom={zoom}
              time={t}
            />
            </BattleNavContext.Provider>
            {layers.map(({ index, alpha }) => {
              const part = parts[index];
              return (
                <div key={index} className="team-page-layer" style={{ opacity: alpha }}>
                  {part.kind === "page"
                    ? <TeamPageView page={part.page} frame={frame} run={pageRun} part2={part2} face={team.face} markFallen={team.markFallen} gear={pages.gear} />
                    : <RulesetPageView rules={rules ?? NO_RULES} frame={frame} run={pageRun} page={rulesView} />}
                </div>
              );
            })}
        </ScaledStage>
        <aside className="export-side export-tabbed" aria-label="Video options">
          <ExportTabs tab={options.tab} onTab={(tab) => setOption("tab", tab)}>
            {{
              format: (
                <>
                  <fieldset className="export-group" disabled={working}>
                    <legend>Aspect ratio</legend>
                    <Segmented<Orientation>
                      label="Aspect ratio"
                      value={orientation}
                      onChange={setOrientation}
                      options={[
                        ["landscape", "16:9", options.log.show ? "1920 × 1080, the log beside the map" : "1920 × 1080"],
                        ["wide", "1.91:1", options.log.show ? "2064 × 1080, the log beside the map" : "2064 × 1080"],
                        ["portrait", "9:16", options.log.show ? "1080 × 1920, the log under the map" : "1080 × 1920"],
                        ["feed", "4:5", options.log.show ? "1080 × 1350, the log under the map" : "1080 × 1350"],
                      ]}
                    />
                  </fieldset>
                  <fieldset className="export-group" disabled={working}>
                    <legend>Video</legend>
                    <div className="export-pairs">
                      <label className="wide">
                        Resolution
                        <select value={options.resolution} onChange={(e) => setOption("resolution", Number(e.target.value))}>
                          {RESOLUTIONS.map(([r, label]) => <option key={r} value={r}>{label}</option>)}
                        </select>
                      </label>
                      <label>
                        Frame rate
                        <select value={options.fps} onChange={(e) => setOption("fps", Number(e.target.value) === 60 ? 60 : 30)}>
                          <option value={30}>30 fps</option>
                          <option value={60}>60 fps (smoother)</option>
                        </select>
                      </label>
                      <label>
                        Quality
                        <select value={options.quality} onChange={(e) => setOption("quality", e.target.value as VideoQuality)}>
                          {QUALITIES.map(([q, label]) => <option key={q} value={q}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                  </fieldset>
                </>
              ),
              layout: (
                <fieldset className="export-group export-layout" disabled={working} aria-label="What the frame shows">
                  <LayoutSection title="Log" note="The latest actions, beside or under the map" on={options.log.show} onToggle={(show) => updateLog({ show })} />
                  <LayoutSection title="Condensed log" note="The latest actions, over the map" on={options.log.condensed} onToggle={(on) => turnOn("condensed", on)}>
                    <CornerPicker label="Condensed log corner" which="condensed" log={options.log} onChange={(c) => placeIn("condensed", c)} />
                    <StepSlider
                      label="# of Lines"
                      stops={MAX_CONDENSED_LINES}
                      value={options.log.condensedLines - 1}
                      onChange={(i) => updateLog({ condensedLines: i + 1 })}
                      valueText={`${options.log.condensedLines} at most`}
                      after={<span className="team-pages-axis-value">{options.log.condensedLines}</span>}
                      variant="timeline"
                      slim
                    />
                    <SizeSlider value={options.log.condensedSize} onChange={(condensedSize) => updateLog({ condensedSize })} />
                  </LayoutSection>
                  <LayoutSection title="Turn counter" note="Turn, phase and step, over the map" on={options.log.counter} onToggle={(on) => setOptionsState((o) => keep({ ...o, log: setCounterEnabled(o.log, on) }))} always={<CounterFields log={options.log} onChange={(log) => setOptionsState((o) => keep({ ...o, log }))} />}>
                    <CornerPicker label="Turn counter corner" which="counter" log={options.log} onChange={(c) => placeIn("counter", c)} />
                    <SizeSlider value={options.log.counterSize} onChange={(counterSize) => updateLog({ counterSize })} />
                  </LayoutSection>
                  <LayoutSection title="Unit counts" note="Each army's units on the map, and the killed" on={options.log.counts} onToggle={(on) => turnOn("counts", on)}>
                    <CornerPicker label="Unit counts corner" which="counts" log={options.log} onChange={(c) => placeIn("counts", c)} />
                    <ZeroCounts checked={options.log.countsZero} onChange={(countsZero) => updateLog({ countsZero })} />
                    <SizeSlider value={options.log.countsSize} onChange={(countsSize) => updateLog({ countsSize })} />
                  </LayoutSection>
                  <AnnotationToggles value={options.log.annotations} onChange={(annotations) => updateLog({ annotations })} />
                </fieldset>
              ),
              replay: (
                <>
                  <fieldset className="export-group" disabled={working}>
                    <legend>Turns</legend>
                    <RangeSlider
                      label="Turns"
                      min={1}
                      max={Math.max(1, turns[turns.length - 1] ?? 1)}
                      start={from}
                      end={to}
                      onChange={(a, b) => { setFrom(a); setTo(b); }}
                    />
                  </fieldset>
                  <fieldset className="export-group" disabled={working}>
                    <legend>Replay</legend>
                    <ReplaySpeedSlider value={speed} onChange={setSpeed} labelled />
                    <label className="export-check" title="Off: only the steps that stand">
                      <input type="checkbox" checked={options.replay.pulses} onChange={(e) => updateReplay({ pulses: e.target.checked })} /> Include Divine Pulse rewinds
                    </label>
                    <label className="export-check" title="Actions in a row on the same unit play together">
                      <input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} /> Group actions
                    </label>
                    {group && (
                      <label className="export-check" title="Play grouped actions one after another">
                        <input type="checkbox" checked={staggered} onChange={(e) => setStaggered(e.target.checked)} /> Stagger grouped actions
                      </label>
                    )}
                    {group && staggered && <StaggerSlider value={staggerShare} onChange={setStaggerShare} labelled />}
                    <div className="export-unit-looks">
                      <span className="field-label">My units</span>
                      <Segmented size="mini" label="Your units on the video's map" value={options.replay.mine} onChange={(mine) => updateReplay({ mine })} options={UNIT_LOOKS} />
                      <span className="field-label">Other units</span>
                      <Segmented size="mini" label="Other units on the video's map" value={options.replay.others} onChange={(others) => updateReplay({ others })} options={UNIT_LOOKS} />
                    </div>
                    <CameraModeSwitch value={mode} onChange={setMode} labelled />
                    <ZoomSlider stops={ZOOM_TILES.length} value={level} onChange={setLevel} valueText={zoomText(level)} after={<ZoomValue level={level} />} />
                    {mode === "dynamic" && (
                      <>
                        <PanSpeedSlider value={panSpeed} onChange={setPanSpeed} labelled />
                        <PanSensitivitySlider value={panMargin} onChange={setPanMargin} labelled />
                      </>
                    )}
                  </fieldset>
                </>
              ),
              team: (
                <>
                  <fieldset className="export-group ruleset-pages" disabled={working}>
                    <legend>Ruleset page</legend>
                    <RulesetPageSection options={options.rules} update={updateRules} rules={rules} page={rulesPage} />
                  </fieldset>
                  {units.length > 0 ? (
                    <fieldset className="export-group team-pages" disabled={working}>
                      <legend>Team pages</legend>
                      <TeamPagesSection team={team} update={updateTeam} pages={pages} units={units} part2={part2} />
                    </fieldset>
                  ) : (
                    <p className="export-note">This recording has no roster snapshot, so no team pages.</p>
                  )}
                </>
              ),
              music: (
                <fieldset className="export-group" disabled={working} aria-label="Music">
                                    {audioError && <p className="export-error" role="alert">{audioError}</p>}
                  <section className="music-source">
                  <h4>Battle music</h4>
                  {music === null && <p className="export-note">The battle themes need your game files reprocessed (Settings &gt; Game files). You can still use your own audio.</p>}
                  <div className="export-music">
                    <label className="music-field">Battle theme
                    <select aria-label="Battle theme" value={themeId} disabled={music === undefined} onChange={(e) => { enableAudio(); setThemeId(e.target.value); }}>
                      <option value="">{music === undefined ? "Loading battle themes…" : "No music"}</option>
                      {THEME_GROUPS.map((group) => {
                        const themes = music?.themes.filter((m) => m.group === group) ?? [];
                        return themes.length ? (
                          <optgroup key={group} label={group}>
                            {themes.map((m) => <option key={m.id} value={m.id}>{m.title}{music && defaultTheme(music, battle.scenario).id === m.id ? " (Default)" : ""}</option>)}
                          </optgroup>
                        ) : null;
                      })}
                    </select>
                    </label>
                  </div>
                  <Segmented<Version> label="Version of the theme" value={version} disabled={!theme || !!thunderNote} onChange={(v) => setOption("version", v)} options={[["rain", "Rain", "The calm version"], ["thunder", "Thunder", "The intense version"]]} />
                  {thunderNote && theme && <p className="export-note">{thunderNote}</p>}
                  <StepSlider label="Music volume" stops={101} value={options.volume} onChange={(v) => setOption("volume", v)} valueText={`${options.volume}%`} variant="timeline" slim after={<span className="export-value">{options.volume}%</span>} />
                  </section>
                  <section className="music-source">
                  <div className="music-source-head"><h4>Your audio</h4><button type="button" className="btn small" onClick={() => { enableAudio(); picker.current?.click(); }} disabled={reading}>{custom ? "Replace audio…" : "Upload audio…"}</button></div>
                  <p className="export-note">Plays along with the battle music.</p>
                  <input
                    ref={picker}
                    type="file"
                    accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac"
                    hidden
                    aria-label="Choose an audio file"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void chooseFile(file);
                    }}
                  />
                  {reading && <p className="export-note" role="status">Reading the file…</p>}
                  {customError && <p className="export-error" role="alert">{customError}</p>}
                  {custom && (
                    <div className={`export-file${usingCustom ? " on" : ""}`}>
                      <span className="export-file-name" title={custom.name}>{custom.name}</span>
                      <span className="export-file-length">{clock(custom.duration)}</span>
                      <button type="button" className="checklist-clear" onClick={removeCustom}>Remove</button>
                    </div>
                  )}
                  {usingCustom && <p className="export-note">{custom.duration * 1000 < total ? "Shorter than the video: it loops." : "Longer than the video: it fades out at the end."}</p>}
                  {custom && <StepSlider label="Audio volume" stops={101} value={options.customVolume} onChange={(v) => setOption("customVolume", v)} valueText={`${options.customVolume}%`} variant="timeline" slim after={<span className="export-value">{options.customVolume}%</span>} />}
                  </section>
                </fieldset>
              ),
            }}
          </ExportTabs>
          <ExportActions
            facts={[`${Math.round(width * scale)} × ${Math.round(height * scale)}`, `${fps} fps`, clock(total / 1000), ...(pages.start.length + pages.end.length ? [`${pages.start.length + pages.end.length} team page${pages.start.length + pages.end.length === 1 ? "" : "s"}`] : []), ...(rulesAt ? ["Ruleset page"] : []), theme ? `${theme.title}${version === "thunder" ? " (Thunder)" : ""}${custom ? " + your audio" : ""}` : usingCustom ? "Your audio" : "No music"]}
            status={status}
            action="Export MP4…"
            onExport={() => void exportVideo()}
            onCancel={() => abort.current?.abort()}
          />
        </aside>
      </div>
    </Modal>
  );
}
