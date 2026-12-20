/** The replay export's options (ReplayExport.tsx): the frame's shape, resolution and quality, the replay's own settings, and how they are kept between visits. */

import type { VideoQuality } from "../../exporting/video";
import type { Version } from "../../exporting/music";
import { DEFAULT_VIDEO_LOG, sanitizeVideoLog, type VideoLogOptions } from "../../exporting/videoLog";
import { type CameraMode, DEFAULT_PAN, DEFAULT_ZOOM, PAN_MARGINS, PAN_SPEEDS, ZOOM_TILES } from "./camera";
import { UNIT_LOOKS, type UnitLook } from "./mapIcons";
import { DEFAULT_STAGGER, REPLAY_SPEEDS, STAGGER_STOPS } from "./replay";
import { DEFAULT_RULESET_PAGE, sanitizeRulesetPage, type RulesetPageOptions } from "./RulesetPage";
import { DEFAULT_TEAM_PAGES, sanitizeTeamPages, type TeamPagesOptions } from "./TeamPages";

/** The frame's shape: 16:9, 1.91:1 (`wide`, laid out like 16:9), 9:16, or 4:5 (`feed`, laid out like 9:16). */
export type Orientation = "landscape" | "wide" | "portrait" | "feed";
const ORIENTATIONS: readonly Orientation[] = ["landscape", "wide", "portrait", "feed"];
/** Whether a frame has the log beside the map (the wide ones) rather than under it. */
export const logBeside = (o: Orientation) => o === "landscape" || o === "wide";

/** The video's frame in CSS pixels; it is drawn at a resolution's scale times that (1.5: 1920 × 1080). */
export const STAGE: Record<Orientation, [number, number]> = { landscape: [1280, 720], wide: [1376, 720], portrait: [720, 1280], feed: [720, 900] };
/** The resolutions offered, by their short side, and the scale each draws the frame at. */
export const RESOLUTIONS: [number, string, number][] = [
  [720, "720p HD", 1],
  [1080, "1080p Full HD", 1.5],
  [1440, "1440p Quad HD", 2],
  [2160, "4K Ultra HD", 3],
];
export const QUALITIES: [VideoQuality, string][] = [["standard", "Standard (smaller file)"], ["high", "High"], ["best", "Best (bigger file)"]];
/** The last step stays on screen this long at the end of the video (ms). */
export const END_HOLD_MS = 2000;

export const ORIENTATION_KEY = "divine-pulse-export-orientation";
export const OPTIONS_KEY = "divine-pulse-export-video";

/** The groups of options, as tabs across the top of the options panel. */
export type ExportTab = "format" | "layout" | "replay" | "team" | "music";
export const TABS: [ExportTab, string][] = [["format", "Format"], ["layout", "UI"], ["replay", "Replay"], ["team", "Team"], ["music", "Music"]];

/** The video's own options, remembered between exports. */
export interface VideoOptions {
  /** The tab the options panel was last on. */
  tab: ExportTab;
  resolution: number;
  fps: 30 | 60;
  quality: VideoQuality;
  /** Which version of the battle theme plays under the video. */
  version: Version;
  /** The music's volume: a whole number of percent, 0 to 100. */
  volume: number;
  customVolume: number;
  /** The team's overview shown before and after the replay (TeamPages.tsx). */
  team: TeamPagesOptions;
  /** The run's ruleset shown before or after the replay (RulesetPage.tsx). */
  rules: RulesetPageOptions;
  /** Whether the frame has the log and how many rows it shows, and whether the map has the condensed log (videoLog.ts). */
  log: VideoLogOptions;
  /** How the replay plays in the video: its own, apart from the battle page's (Settings → Battle Replay). */
  replay: VideoReplayOptions;
}

/** How a video's replay plays and its camera pans. */
export interface VideoReplayOptions {
  speed: number;
  /** Grouped actions play together, staggered by `stagger` (0-1) when `staggered`. */
  group: boolean;
  staggered: boolean;
  stagger: number;
  panSpeed: number;
  panMargin: number;
  /** Replay every use of Divine Pulse and what it undid, or (false) only the steps that finally stand. */
  pulses: boolean;
  /** How units are drawn on the video's map: your units, and everyone else. */
  mine: UnitLook;
  others: UnitLook;
  /** The camera: panning to each beat or held still, and its zoom level (an index into ZOOM_TILES). */
  camera: CameraMode;
  zoom: number;
}
const DEFAULT_REPLAY: VideoReplayOptions = { speed: 1, group: true, staggered: true, stagger: DEFAULT_STAGGER, panSpeed: DEFAULT_PAN.speed, panMargin: DEFAULT_PAN.margin, pulses: true, mine: "portraits", others: "sprites", camera: "dynamic", zoom: DEFAULT_ZOOM };
const isUnitLook = (v: unknown): v is UnitLook => UNIT_LOOKS.some(([look]) => look === v);

function sanitizeReplay(saved: unknown): VideoReplayOptions {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<Record<keyof VideoReplayOptions, unknown>>;
  const among = (value: unknown, stops: readonly number[], fallback: number) => (stops.includes(value as number) ? (value as number) : fallback);
  return {
    speed: among(s.speed, REPLAY_SPEEDS, DEFAULT_REPLAY.speed),
    group: s.group !== false,
    staggered: s.staggered !== false,
    stagger: among(s.stagger, STAGGER_STOPS, DEFAULT_REPLAY.stagger),
    panSpeed: among(s.panSpeed, PAN_SPEEDS, DEFAULT_REPLAY.panSpeed),
    panMargin: among(s.panMargin, PAN_MARGINS, DEFAULT_REPLAY.panMargin),
    pulses: s.pulses !== false,
    mine: isUnitLook(s.mine) ? s.mine : DEFAULT_REPLAY.mine,
    others: isUnitLook(s.others) ? s.others : DEFAULT_REPLAY.others,
    camera: s.camera === "static" ? "static" : "dynamic",
    zoom: among(s.zoom, ZOOM_TILES.map((_, i) => i), DEFAULT_REPLAY.zoom),
  };
}

const DEFAULT_OPTIONS: VideoOptions = { tab: "format", resolution: 1080, fps: 30, quality: "high", version: "rain", volume: 75, customVolume: 75, team: DEFAULT_TEAM_PAGES, rules: DEFAULT_RULESET_PAGE, log: DEFAULT_VIDEO_LOG, replay: DEFAULT_REPLAY };

export function loadOptions(): VideoOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}") as Partial<VideoOptions>;
    return {
      tab: TABS.find(([t]) => t === saved.tab)?.[0] ?? DEFAULT_OPTIONS.tab,
      resolution: RESOLUTIONS.some(([r]) => r === saved.resolution) ? saved.resolution! : DEFAULT_OPTIONS.resolution,
      fps: saved.fps === 60 ? 60 : 30,
      quality: QUALITIES.some(([q]) => q === saved.quality) ? saved.quality! : DEFAULT_OPTIONS.quality,
      version: saved.version === "thunder" ? "thunder" : "rain",
      volume: Number.isInteger(saved.volume) && saved.volume! >= 0 && saved.volume! <= 100 ? saved.volume! : DEFAULT_OPTIONS.volume,
      customVolume: Number.isInteger(saved.customVolume) && saved.customVolume! >= 0 && saved.customVolume! <= 100 ? saved.customVolume! : DEFAULT_OPTIONS.customVolume,
      team: sanitizeTeamPages(saved.team),
      rules: sanitizeRulesetPage(saved.rules),
      log: sanitizeVideoLog(saved.log),
      replay: sanitizeReplay(saved.replay),
    };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

export function loadOrientation(): Orientation {
  try {
    const kept = localStorage.getItem(ORIENTATION_KEY);
    return ORIENTATIONS.find((o) => o === kept) ?? "landscape";
  } catch {
    return "landscape";
  }
}
