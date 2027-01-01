import type { GameId, RunSummary, Unit, ValueKey } from "./api";
import type { RosterWindow } from "./rosterWindows";
import type { Route } from "./routes";

/** What differs between games: everything a page draws, names or offers that isn't true of every game. */
export interface GameFeatures {
  /** How an empty Roster names the game to start. */
  shortName: string;
  /** Three Houses' eBST (offense and defense types), battalions and routes. */
  ebst: boolean;
  battalions: boolean;
  routes: boolean;
  charm: boolean;
  /** Battles are read, so there is a score, level-up luck, history and class history. */
  battles: boolean;
  /** The game has reference data and art: the Archive, portraits, sprites, icons, houses, crests and supports. */
  reference: boolean;
  /** The Planner (and its plans). */
  planner: boolean;
  mastery: boolean;
  /** A unit's level, EXP and weapon ranks are read with the roster. */
  levels: boolean;
  combatArts: boolean;
  /** Spells are apart from the rest of the inventory. */
  spells: boolean;
  /** Stat values can be shown with bonuses removed. */
  baseValues: boolean;
  /** Stat names that differ from the usual ones (api.ts LABELS). */
  statLabels: Partial<Record<ValueKey, string>>;
  /** Stat explanations in place of statInfo.ts's. */
  statInfo: Partial<Record<string, { name: string; text: string }>>;
  abilitiesLabel: "Abilities" | "Skills";
  /** The Roster windows offered. */
  rosterWindows: readonly RosterWindow[];
  /** Pages left out while a run of this game is loaded. */
  hiddenPages: readonly Route["page"][];
}

/** Each game's features, as Divine Pulse reads them. */
export const GAME_FEATURES: Record<GameId, GameFeatures> = {
  fe3h: {
    shortName: "FE3H",
    ebst: true, battalions: true, routes: true, charm: true, battles: true, reference: true, planner: true, mastery: true, levels: false,
    combatArts: true, spells: true, baseValues: true,
    statLabels: {},
    statInfo: {},
    abilitiesLabel: "Abilities",
    rosterWindows: ["before-battle", "compare-units", "team-plan", "recruitment", "armory", "fallen", "export-team", "unit-story"],
    hiddenPages: [],
  },
  fea: {
    shortName: "Fire Emblem Awakening",
    ebst: false, battalions: false, routes: false, charm: false, battles: false, reference: false, planner: false, mastery: false, levels: true,
    combatArts: false, spells: false, baseValues: false,
    statLabels: { dex: "Skl" },
    // As the game's own help explains them.
    statInfo: {
      level: { name: "Level", text: "100 EXP raises it by one." },
      str: { name: "Strength", text: "Damage with physical attacks." },
      mag: { name: "Magic", text: "Damage with magical attacks." },
      dex: { name: "Skill", text: "Hit rate, and how often critical hits come." },
      spd: { name: "Speed", text: "Helps avoid attacks. 5 or more above the opponent's, the unit strikes twice." },
      lck: { name: "Luck", text: "Lowers the risk of enemy critical hits, among other things." },
      def: { name: "Defense", text: "Reduces damage taken from physical attacks." },
      res: { name: "Resistance", text: "Reduces damage taken from magical attacks." },
    },
    abilitiesLabel: "Skills",
    rosterWindows: ["compare-units", "armory", "fallen"],
    hiddenPages: ["battle", "history", "archive", "supports"],
  },
};

/** A run's (or unit's) game's features; none, or a game this build doesn't know, is Three Houses (as runs from before 2.0 are). */
export function featuresOf(run: Pick<RunSummary, "game"> | Pick<Unit, "game"> | null | undefined): GameFeatures {
  return GAME_FEATURES[run?.game ?? "fe3h"] ?? GAME_FEATURES.fe3h;
}

/** The games a new run can be for, Three Houses first (the default). */
export const GAME_CHOICES: readonly (readonly [GameId, string])[] = [["fe3h", "Three Houses"], ["fea", "Awakening"]];

/** The game to name on a run's card: null for Three Houses, which goes without saying. */
export function otherGameName(run: Pick<RunSummary, "game">): string | null {
  return run.game === "fea" ? "Fire Emblem Awakening" : null;
}

/** A run's units marked with its game, so nothing looks an Awakening unit up in Three Houses' data by its name.
 * Three Houses units are returned as they are. */
export function unitsOfGame(units: Unit[], game: GameId | undefined): Unit[] {
  return !game || game === "fe3h" ? units : units.map((u) => ({ ...u, game }));
}

/** Whether the game has this Roster column (or sort). */
export function hasColumn(features: GameFeatures, key: string): boolean {
  if (key === "ebst") return features.ebst;
  if (key === "level") return features.levels;
  if (key === "cha") return features.charm;
  if (key === "score" || key === "luck") return features.battles;
  return true;
}

/** The sort to use where the one picked (kept for every run) is a column this game lacks: Score for eBST, else name. */
export function rosterSort<K extends string>(picked: { key: K; dir: 1 | -1 }, features: GameFeatures): { key: K | "name" | "score"; dir: 1 | -1 } {
  if (hasColumn(features, picked.key)) return picked;
  if (picked.key === "ebst" && features.battles) return { ...picked, key: "score" };
  return { key: "name", dir: 1 };
}
