import type { EbstBackup, EbstConfig } from "./ebst";
import type { Rule } from "./ruleset";
import type { SkillKey } from "./reference/types";

export const STAT_KEYS = ["str", "mag", "dex", "spd", "lck", "def", "res", "cha"] as const;
export const VALUE_KEYS = ["hp", "mv", ...STAT_KEYS] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type ValueKey = (typeof VALUE_KEYS)[number];

/** Fire Emblem Awakening's weapon types, in the game's order. */
export const WEAPON_KEYS = ["sword", "lance", "axe", "bow", "tome", "staff"] as const;
export type WeaponKey = (typeof WEAPON_KEYS)[number];

export const LABELS: Record<ValueKey, string> = {
  hp: "HP", mv: "Mv", str: "Str", mag: "Mag", dex: "Dex", spd: "Spd",
  lck: "Lck", def: "Def", res: "Res", cha: "Cha",
};


export type RunRoute = "black-eagles" | "blue-lions" | "golden-deer" | "cf" | "ss" | "am" | "vw";

/** The unit with the highest score over a run's battles, with what it takes to draw its sprite. */
export interface BestUnit {
  key: string;
  name: string;
  class_id: number | null;
  character: number | null;
  female: boolean;
  look: string | null;
  /** Its run score. */
  score?: number;
}

/** A game's id, as the backend's domain/games.py names it. */
export type GameId = "fe3h" | "fea";

export interface RunSummary {
  id: string;
  name: string;
  /** The game the run is a playthrough of (runs from before 2.0 are Three Houses). */
  game: GameId;
  unit_count: number;
  route: RunRoute | null;
  /** Short labels the player gave the run (Maddening, Ironman…); none on runs from before tags. */
  tags?: string[];
  created_at: string;
  updated_at: string;
  /** Finished battles. */
  battle_count: number;
  /** The newest main-story battle, finished or in progress (its name is "" until read). */
  last_chapter: { scenario: number; name: string } | null;
  best_unit: BestUnit | null;
}

export interface Unit {
  /** Set by the app on another game's units (games.ts unitsOfGame); absent for Three Houses. */
  game?: GameId;
  key: string;
  name: string;
  full_name: string;
  class_name: string;
  /** "Male" / "Female" (from the Status page), or "". */
  gender: string;
  displayed: Record<ValueKey, number>;
  bonuses: Partial<Record<ValueKey, number>>;
  effective_bonuses: Partial<Record<ValueKey, number>>;
  base_values: Record<ValueKey, number>;
  /** The unit's eBST setup: offense and defense types, and which other stats count. */
  ebst_effective: EbstConfig;
  /** Byleth's hair as the game has it now (game memory only): green from the Sothis merge on. */
  look?: "dark" | "green" | null;
  /** Byleth's birthday as the player set it ("3/5", month/day; game memory only). */
  birthday?: string | null;
  blue: ValueKey[];
  boosted_unexplained: ValueKey[];
  personal_ability: string;
  abilities: string[];
  accessory: string | null;
  /** Equipped combat arts (game memory only; absent on units saved before arts were read). */
  combat_arts?: string[];
  /** Weapons, items, equipment and learned spells it carries (game memory only). */
  inventory?: InventoryItem[];
  /** Learned abilities and combat arts, and the assigned battalion ("" for none) (game memory only). */
  learned_abilities?: string[];
  learned_arts?: string[];
  battalion?: string;
  /** The battalion's ID in the import; absent in older saved runs. */
  battalion_id?: number | null;
  /** Its state as last read from game memory (null/absent: not read): cumulative experience (level = exp / 100 + 1,
   * capped at 400), endurance left, and gambit uses left during a battle (null between battles: the game refills
   * them). */
  battalion_exp?: number | null;
  battalion_endurance?: number | null;
  gambit_uses?: number | null;
  /** Current skill progress from game memory, when its roster fields are known. */
  skills?: Partial<Record<SkillKey, { rank: string; exp: number }>>;
  /** Level, the EXP towards the next, and the ranks of the weapons its class uses (Awakening; null/absent: not read). */
  level?: number | null;
  exp?: number | null;
  weapon_ranks?: Partial<Record<WeaponKey, { rank: string; exp: number }>>;
  /** The classes it has mastered, as read from game memory (null/absent: not read yet; [] none). */
  mastered_classes?: string[] | null;
  updated_at: string;
  /** Dead (Classic mode): the battle and step of its log where it fell. null/absent while alive. */
  death?: Death | null;
  /** Whether the game has it in the army as of the last read between battles (absent/true on older servers). */
  in_army?: boolean;
  /** Whether the Roster shows it: in the army, or dead. Units off the Roster keep their history. */
  on_roster?: boolean;
  /** The unit's run score (damage dealt plus half the healing done, averaged over the completed battles it was deployed in, not as an adjutant); 0 when none. */
  score?: number;
  /** The player's plan (the Roster's Planner); absent on older servers. */
  plan?: UnitPlan;
  /** The player's marks beside the name on the Roster, "<shape>-<color>" (marks.ts), up to 5; absent on older servers. */
  marks?: string[];
}

/** What the player plans for a unit: Archive names, target skill ranks, and notes with links written as
 * @[label](kind:id). */
export interface UnitPlan {
  classes: string[];
  skills: Partial<Record<SkillKey, string>>;
  arts: string[];
  abilities: string[];
  equipment: string[];
  battalion: string;
  /** Support partners (Archive character keys) and the rank to reach, in the player's order. */
  supports: PlanSupport[];
  notes: string;
}

export type PlanSupportRank = "C" | "B" | "A" | "A+" | "S";
export interface PlanSupport { partner: string; rank: PlanSupportRank }

export const EMPTY_PLAN: UnitPlan = { classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "" };
/** What a unit can have equipped at once; the plan holds no more. */
export const PLAN_MAX = { arts: 3, abilities: 5, equipment: 6 } as const;

/** Where a unit died (the game's own "Is Dead" flag, or marked by hand): all empty but `manual` when no fall of it was
 * recorded. */
export interface Death {
  battle_id: string | null;
  /** The battle's map name when it happened. */
  battle_name: string;
  scenario: number | null;
  turn: number | null;
  /** The "fell" log entry's history position and time (seconds since the battle started). */
  step: number | null;
  t: number | null;
  /** Who caused it, if known. */
  by: string | null;
  /** Marked dead by the user. */
  manual: boolean;
  at: string;
}

export interface Settings {
  active_run_id: string | null;
  max_recordings: number;
  window_mode: "windowed" | "fullscreen";
  /** Where the game is read from: the Eden emulator, FE3H Recomp (the native Windows recompilation), or Ryujinx's
   * family (Astris on macOS, Ryubing). */
  memory_reader: "auto" | "eden" | "recomp" | "ryujinx";
  /** What happens when a one-time battle is fought again: keep the best copy, or ask. */
  duplicate_battles: "keep_best" | "keep_latest" | "ask";
  /** Look for a newer release on GitHub when the app starts. */
  check_updates: boolean;
  /** Open Divine Pulse when Eden or FE3H Recomp starts. */
  launch_with_game: boolean;
  /** The version whose banner was dismissed (e.g. "1.4.4"); save "" to clear it. */
  update_dismissed: string | null;
  /** Older automatic snapshots of the save folder to keep (0: none are taken automatically). */
  save_backups: number;
  /** The save folder to back up; null finds Eden's, Ryujinx's family's and FE3H Recomp's automatically. Save "" to go back to that. */
  save_folder: string | null;
  /** Emulator programs the player added (full paths), for a Citra fork or a renamed copy not known by name. */
  emulator_paths: string[];
}

/** A Fire Emblem game Divine Pulse knows; "detect" ones are found running but not read yet. */
export interface SupportedGame {
  id: string;
  name: string;
  console: "switch" | "3ds";
  console_name: string;
  support: "full" | "roster" | "detect";
}

/** An emulator or native port running now, and the game open in it when its window title names one. */
export interface RunningProgram {
  name: string;
  console: "switch" | "3ds" | null;
  console_name: string | null;
  pid: number;
  path: string | null;
  /** A SupportedGame id, or null when no supported game is open. */
  game: string | null;
  title: string;
  /** Found through one of the emulator paths the player added. */
  added: boolean;
}

/** Settings > Games and emulators (GET /api/games). */
export interface GamesOverview {
  games: SupportedGame[];
  running: RunningProgram[];
  paths: { path: string; exists: boolean; program: string }[];
  /** The emulators found by name, without adding a path. */
  emulators: { name: string; console: string; console_name: string }[];
}

/** A snapshot of a save folder: every save in it at one moment (GET /api/save-backups). */
export interface SaveSnapshot {
  /** Its folder's name, which identifies it. */
  id: string;
  /** auto: taken when the game saved; manual: Back Up Now; restore: the saves as they were just before a restore. */
  kind: "auto" | "manual" | "restore";
  /** When the game wrote the saves (auto), or when it was taken; local time, ISO 8601. */
  time: string;
  /** The files in it, by their path in the save folder ("slot00", "system"). */
  files: string[];
  size: number;
  /** The files that differ from the snapshot before it; null for the oldest. */
  changed: string[] | null;
  /** Of those, the ones the snapshot before it didn't have, and the ones this one no longer has; null for the oldest. */
  added: string[] | null;
  removed: string[] | null;
  /** The save folder holds exactly this snapshot now. */
  current: boolean;
}

/** A save folder and its snapshots, newest first. */
export interface SaveFolderBackups {
  id: string;
  path: string;
  /** False when the folder is gone (its snapshots can still be restored to it). */
  found: boolean;
  /** The save files in the folder now, and when the game last wrote one (null when there are none). */
  current: { files: string[]; time: string | null };
  snapshots: SaveSnapshot[];
}

/** The save folders being backed up, where the snapshots go, and whether the game is open (GET /api/save-backups). */
export interface SaveBackupStatus {
  sources: string[];
  folder: string;
  /** Eden, Ryubing/Ryujinx or FE3H Recomp is running: restoring waits until it's closed. */
  game_running: boolean;
  saves: SaveFolderBackups[];
}

export type SettingsInput = Partial<Pick<Settings, "max_recordings" | "window_mode" | "memory_reader" | "duplicate_battles" | "check_updates" | "launch_with_game" | "update_dismissed" | "save_backups" | "emulator_paths">> & { save_folder?: string };

/** The startup check for a newer release (GET /api/update, SSE `update`). */
export interface UpdateStatus {
  current: string;
  latest: string | null;
  url: string | null;
  available: boolean;
  checked: boolean;
}

/** Settings → Storage: sizes of the data folder's parts and each run's files (GET /storage). */
export interface StoragePart { id: string; label: string; bytes: number; files: number; note: string }
export interface RunStorage { run_id: string; name: string; run_bytes: number; battles_bytes: number; set_aside_bytes: number }
export interface StorageReport { folder: string; total: number; parts: StoragePart[]; runs: RunStorage[] }

/** A finished battle of any run, in the fields personal bests compare (GET /battles/records). */
export interface BattleSummary {
  run_id: string;
  run_name: string;
  battle_id: string;
  scenario: number;
  quest: number | null;
  map_name: string;
  turn: number;
  seconds: number;
  started_at: string;
  divine_pulses: number;
  route: string | null;
}

/** One copy of a battle that appears more than once in a run. */
export interface DuplicateCopy {
  id: string;
  started_at: string;
  ended_at: string | null;
  seconds: number;
  turn: number;
  enemies_defeated: number;
  enemies_start: number;
  log_len: number;
}

export interface DuplicateGroup {
  scenario: number;
  quest: number | null;
  name: string;
  /** The copy to keep by default. */
  best: string;
  /** Newest first. */
  battles: DuplicateCopy[];
}

export interface DuplicateGroups { groups: DuplicateGroup[] }

/** What the game reader is doing. */
export interface AutoStatus {
  /** Keys of the units in the battle in progress (empty outside a battle). */
  battle: string[];
  state: "off" | "watching" | "no_run" | "error" | "held";
  /** What the last read saw, e.g. "15 units". */
  seeing: string | null;
  message: string;
  /** The game has a save loaded that isn't the active run's ("held"): nothing is synced until the player chooses. */
  save_prompt?: SavePromptInfo | null;
}

/** A save held back from the active run, and the runs it belongs to (newest first; none: no run follows it). */
export interface SavePromptInfo {
  run_id: string;
  matches: { id: string; name: string; updated_at: string }[];
}

// Battles

export interface BattleUnit {
  key: string;
  name: string;
  class_name: string;
  start_level: number;
  level: number;
  /** On-screen values at the start of the battle and now (hp = max HP). */
  start: Record<ValueKey, number>;
  now: Record<ValueKey, number>;
  on_map: boolean;
  /** Key of the unit it's the adjutant of: in the battle, not on the map. */
  adjutant_of?: string | null;
  /** On your side (team 0) in this battle without being in your army's roster: logged as yours, but with no Roster entry. */
  guest?: boolean;
  /** Spent this battle: weapon durability, consumable items and spell uses. */
  weapon_uses: number;
  item_uses: number;
  spells_cast: number;
  /** What the unit has left (null until its battle record is read). */
  spell_uses_left: number | null;
  /** The most spell uses seen this battle (full at the start). */
  spell_uses_full: number | null;
  /** Uses left of its most worn weapon that isn't broken. */
  weakest_weapon: number | null;
  broken_weapons: number;
  consumables_left: number | null;
  /** Its items, then its spells, as last read (absent in battles saved before inventories were kept). */
  inventory?: InventoryItem[];
  /** Equipped roster accessory, when known. */
  accessory?: string | null;
  /** Equipped combat arts, as last read (absent in battles saved before arts were read). */
  arts?: string[];
  /** Battalion assignment recorded with this battle; null/absent in older recordings, "" for none. */
  battalion?: string | null;
  battalion_id?: number | null;
  /** Its state in this battle, as last read; null/absent when not recorded (older recordings). */
  battalion_exp?: number | null;
  battalion_endurance?: number | null;
  gambit_uses?: number | null;
  /** Rattled by a gambit when last read: its battalion's modifiers don't apply. Null/absent: not read. */
  rattled?: boolean | null;
  /** What it used, most used first, from the game's history (null or absent = not tracked). */
  usage?: Usage[] | null;
  /** Current HP; the rest from the game's record of the battle (null = not tracked). */
  hp: number | null;
  /** Map position, as last read (absent in battles saved before positions were kept). */
  x?: number | null;
  y?: number | null;
  /** Has acted this phase (greyed out in game), as last read; null or absent until read. */
  acted?: boolean | null;
  /** For its sprite on the map (game memory only): the game's class and character IDs, and whether it's female. */
  /** What it fights with, for its map badge (as EnemyStats.weapon). */
  weapon?: string;
  class_id?: number | null;
  character?: number | null;
  /** Byleth's hair in this battle: "green" after the Sothis merge. */
  look?: "dark" | "green" | null;
  /** The faction ID on its battle record, as the game has it now (null or absent: not read). */
  allegiance?: number | null;
  female?: boolean;
  damage_taken: number | null;
  /** HP the unit got back. */
  healed: number | null;
  /** HP it restored to other units. */
  healing_given: number | null;
  damage_dealt: number | null;
  /** Other units it defeated, and fights it was in (from its Victories / Battles counters). */
  defeats: number | null;
  combats?: number | null;
  tiles_moved: number | null;
  level_ups: number;
  gains: Partial<Record<ValueKey, number>>;
}

export type BattleEventKind = "start" | "turn" | "level_up" | "stat_up" | "divine_pulse" | "joined" | "left" | "enemies" | "end";

export interface BattleEvent {
  /** Seconds since the battle started. */
  t: number;
  kind: BattleEventKind;
  text: string;
  unit: string | null;
  gains: Partial<Record<ValueKey, number>>;
}


/** spell: a staff that changed no HP (Rescue, Ward...); art: a combat art that isn't an attack (Swap, Draw Back...);
 * act: an action the tracker can't identify. */
export type LogKind = "phase" | "move" | "wait" | "attack" | "defeat" | "fell" | "heal" | "spell" | "item" | "art" | "rally" | "gambit" | "act" | "pulse";

/** One line of the action log, like the game's Divine Pulse list. */
export interface LogEntry {
  t: number;
  turn: number | null;
  kind: LogKind;
  text: string;
  /** Army unit key of whoever acted, if one of yours. */
  unit: string | null;
  /** Army unit key, or the other unit's name ("Brigand 3"). */
  target: string | null;
  /** A fight worked out from HP changes because the game's history couldn't be read: how sure (0-1). Null: exact. */
  confidence?: number | null;
  /** Who acted and on whom ("a:<key>" for your units, "e:<slot>" for others; for "fell", the fallen unit and who caused it). */
  actor_id?: string | null;
  target_id?: string | null;
  /** HP the target lost, HP the actor lost (a counterattack), HP restored. */
  dealt?: number | null;
  taken?: number | null;
  restored?: number | null;
  /** 0 player, 1 enemy, 2 other. */
  phase?: number | null;
  /** The spell or item used ("Rescue", "Vulnerary"), when the game's history names it. */
  detail?: string | null;
  /** Position in the game's history of the action (null: not from it). The same position is the same moment in every timeline. */
  step?: number | null;
}

/** A timeline a Divine Pulse undid. Branches form a tree: 0 is the timeline that stands; a branch splits from its parent at
 * history position `fork` (everything in the parent before it happened in the branch too). */
export interface Branch {
  id: number;
  parent: number;
  fork: number;
  turn: number | null;
  /** When time was turned back (seconds since the battle started). */
  at: number;
  /** What happened in it from the fork on, and the tracker's events then (units leaving, level-ups). */
  log: LogEntry[];
  events: BattleEvent[];
  /** Complete map history as it stood before this rewind (absent in older recordings). */
  map_steps?: MapStep[];
  map_presence?: Battle["map_presence"];
}

/** A weapon, spell, combat art, item or Rally a unit used in a battle. */
export interface Usage {
  kind: "weapon" | "spell" | "art" | "item" | "rally" | "gambit";
  id: number;
  name: string;
  /** Actions it was used in (a weapon's counterattacks too). */
  times: number;
  /** Uses it cost: durability (a combat art's cost included), spell casts, items. */
  spent: number;
  /** Damage dealt with it. */
  damage: number;
  /** As InventoryItem.weapon (weapons and spells). */
  weapon?: string | null;
}

/** One item or spell a unit carries: uses left, and `full` its uses when new (null when not known). */
/** A backup of every run (GET /api/backup): each entry is a run export (`divine-pulse-run`). */
export interface BackupFile {
  format: "divine-pulse-backup";
  version: 1;
  runs: { format: string; version: number; run: { name: string }; battles: unknown[] }[];
  skipped: string[];
}

export interface RestoredBackup {
  added: { id: string; name: string }[];
  replaced: { id: string; name: string }[];
  skipped: { name: string; why: string }[];
}

export interface InventoryItem {
  id: number;
  name: string;
  kind: "weapon" | "equipment" | "item" | "spell" | "other";
  uses: number;
  full: number | null;
  /** True only when game memory explicitly reports this item slot as equipped. */
  equipped?: boolean;
  /** A weapon's or spell's type, for its icon: "sword", "lance", "axe", "bow", "gauntlets", "reason", "faith", "dark". */
  weapon?: string | null;
}

/** One of the other units on the map, over the battle. */
export interface EnemyStats {
  /** As BattleUnit.inventory. */
  inventory?: InventoryItem[];
  accessory?: string | null;
  usage?: Usage[] | null;
  slot: number;
  /** "Bandit 3" */
  label: string;
  /** The game's name for it ("Bandit"), else empty. */
  name: string;
  class_name: string;
  level: number;
  max_hp: number;
  hp: number | null;
  /** Fights this battle, and your units it defeated (its counters). */
  combats: number;
  defeats: number;
  /** From the game's history (null = not tracked). */
  damage_dealt: number | null;
  damage_taken: number | null;
  tiles_moved: number | null;
  /** Name of the unit that defeated it. */
  defeated_by: string | null;
  /** On the map with HP left, as last read. */
  on_map: boolean;
  /** Taken off the map with HP left, as last read (the story removed it, or it escaped): not drawn. */
  left?: boolean;
  /** In the fog of war, as last read: on the map but out of your units' sight. Not drawn or listed; still counted. */
  fogged?: boolean;
  /** Map position, as last read (a defeated unit keeps the tile it fell on). */
  x?: number | null;
  y?: number | null;
  /** What it fights with, for its map icon: "sword", "lance", "axe", "bow", "gauntlets", "reason", "faith", "dark" or "". */
  weapon?: string;
  /** For its sprite on the map: the game's class ID (null: not read), whether it's female, its army, and for a
   * character of their own (not a generic unit), the game's character ID. */
  class_id?: number | null;
  female?: boolean;
  /** "object": not a unit but a thing with HP of its own (a breakable wall). */
  side?: "player" | "enemy" | "ally" | "third" | "object";
  /** Spaces it can move now, as last read (null: not known). */
  movement?: number | null;
  character?: number | null;
  /** The faction ID on its battle record, as the game has it now (null or absent: not read). */
  allegiance?: number | null;
}

/** Where units stood after one step of the game's history: only the units the step changed (everyone on the first). */
export interface MapStep {
  /** Position in the history (LogEntry.step). */
  step: number;
  turn: number;
  /** 0 player, 1 enemy, 2 other. */
  phase: number;
  actor: string | null;
  target: string | null;
  /** uid ("a:<key>" / "e:<slot>") -> [x, y, HP]. */
  units: Record<string, [number, number, number]>;
}

/** One kind of tile on the battle map. */
export interface TerrainTile {
  name: string;
  /** Colour group: plain, floor, forest, water, mountain, wall, bridge, sand, heal, hazard, fort. */
  kind: string;
  /** The game's movement group ("Forest", "Fliers only"). */
  effect: string;
  avo: number;
  defense: number;
  res: number;
  /** % of max HP per turn (negative: damage). */
  heal: number;
  /** Who can stand on it. */
  enter: "all" | "fliers" | "none";
  /** A breakable wall's HP (0 or missing: not breakable). */
  wall_hp?: number;
}

export interface TrendPoint {
  /** Seconds since the battle started. */
  t: number;
  chance: number;
  /** Share of max HP the army and the other units had (0-1), once current HP is located. */
  army_hp: number | null;
  enemy_hp: number | null;
}

export interface OutlookFactor {
  label: string;
  /** How much this factor moves the chance, in percentage points. */
  points: number;
  detail: string;
}

/** An army unit that could fall: low on HP with other units in reach. */
export interface AtRisk {
  key: string;
  name: string;
  hp: number;
  max_hp: number;
  /** Other units in reach (null: positions not read). */
  near: number | null;
  level: "danger" | "exposed";
  /** Losing it loses the battle. */
  critical: boolean;
  /** Player phase: it hasn't acted, so it can still step out of reach (its risk counts for less). */
  pending?: boolean;
  /** The phase in progress: 0 player, 1 enemy, null when unknown. */
  phase?: number | null;
  /** Enemy phase: the share of the reach on it at the phase's start that is still to act (1 = all of it). */
  left?: number;
  /** Chance it falls before your next turn, where it stands (hit, avoid and crits counted), when worked out. */
  death?: number;
  /** The most damage the units that can strike it could deal together. */
  max_damage?: number;
}

export interface Outlook {
  /** With confidence "high": the chance of getting through the turn without losing the battle; else of winning it. */
  chance: number;
  confidence: "low" | "medium" | "high";
  factors: OutlookFactor[];
  /** Most at risk first. */
  at_risk: AtRisk[];
}

/** A moment of a recorded battle the player bookmarked: a row of its log (#342). */
export interface BattleBookmark {
  /** The row's key in the battle's chronicle (the `moment=` battle link opens the replay there). */
  key: string;
  /** Seconds into the battle. */
  t: number;
  label: string;
}

export interface Battle {
  route?: RunRoute | null;
  id: string;
  run_id: string;
  started_at: string;
  ended_at: string | null;
  /** Seconds the game was away from the battle (quit with a bookmark, then resumed): not counted in its time. */
  away_s?: number;
  /** Which battle this is: the game's scenario id (battle/scenarios.ts) and its name, once read. */
  scenario?: number | null;
  map_name?: string;
  units: BattleUnit[];
  /** Roster as captured before this battle; absent on older recordings. */
  roster_snapshot?: Record<string, Unit> | null;
  /** Other units on the map (enemies, as far as the game data tells). */
  enemies_start: number;
  enemies_now: number;
  divine_pulses: number;
  /** From game fields located later (null until then). */
  turn: number | null;
  divine_pulse_charges: number | null;
  enemies_defeated: number | null;
  army_hp: number | null;
  army_max_hp: number | null;
  enemy_hp: number | null;
  events: BattleEvent[];
  /** Every action seen, newest last. */
  log: LogEntry[];
  /** Timelines undone by Divine Pulse; log, events and stats are the timeline that stands. */
  branches?: Branch[];
  /** Names for the other units ("Bandit 3"), and each one's stats over the battle, by pool slot. */
  enemy_labels?: Record<string, string>;
  enemy_stats?: Record<string, EnemyStats>;
  /** The part of the map units have stood on so far, in tiles (null until a position is read). */
  map_w?: number | null;
  map_h?: number | null;
  /** Which map the battle is on (the import's data/maps.json), with `terrain`. */
  map_id?: number | null;
  /** The quest the battle is for, by its row in the game's quest table (null: not for a quest, or not read). */
  quest?: number | null;
  /** Where everyone stood after each step of the game's history, to replay the battle (empty without it). */
  map_steps?: MapStep[];
  /** When other units came onto the map or left it without being defeated: uid -> [step, on the map from then] in
   * order (not listed: on the map all along). */
  map_presence?: Record<string, [number, boolean][]>;
  /** The map's terrain: a terrain ID per tile, rows from y = 0 (null: not read), and what each ID on it is. */
  terrain?: number[][] | null;
  terrain_tiles?: Record<string, TerrainTile>;
  /** The tile the game's map cursor is on, as last read (null: not read). The Map tab follows it. */
  cursor?: [number, number] | null;
  /** The danger zones the game shows now (live): its Danger Area (ZR) on, and the slots of the enemies marked with A. */
  danger_area?: boolean;
  danger_marked?: number[];
  /** The outlook over the battle: a point whenever it changed. */
  trend: TrendPoint[];
  /** Moments the player bookmarked, in time order (absent from older battles). */
  bookmarks?: BattleBookmark[];
  /** The player's note on the battle as a whole; absent or null: none. */
  note?: string | null;
  active: boolean;
  seconds: number;
  level_ups: number;
  stat_points: number;
  weapon_uses: number;
  spells_cast: number;
  item_uses: number;
  /** Spell uses the army on the map has left, and had at most (null until read). */
  spell_uses_left: number | null;
  spell_uses_full: number | null;
  /** The battle in progress only. */
  outlook: Outlook | null;
}

/** Version, where this install keeps runs, battles and settings, and whether it runs in the desktop window. */
export interface About {
  version: string;
  data_dir: string;
  /** Shown in the desktop window (not the browser), where window_mode applies. */
  desktop: boolean;
  /** The operating system the tracker runs on. */
  platform: "windows" | "macos" | "linux";
}

export interface GameAssetsJob {
  state: "idle" | "running" | "done" | "failed";
  phase: string | null; done: number; total: number; error: string | null;
  /** Where the files come from; NSP files are unpacked first. */
  source?: "dump" | "nsp";
  /** When the import started (seconds since 1970). */
  started?: number;
  /** Files written so far by the import step. */
  files?: number;
  /** While NSP files are unpacked: the part being unpacked and how many of its files are written. */
  step?: { label: string; done: number; total: number; current: string };
}
export interface GameFilesStatus {
  available: boolean; version?: string | null; dlc?: string[];
  error?: string;
  created?: string; files?: number; outdated?: boolean; job?: GameAssetsJob;
  /** What the import holds, part by part (absent from older servers). */
  contents?: GameFilesContent[];
}
export interface GameFilesContent { id: string; name: string; present: boolean; detail: string | null }
export interface GameFilesScan {
  version: string | null;
  parts: GameFilesPart[]; importable: boolean; problems: string[];
}
export interface GameFilesPart { id: string; name: string; found: boolean; detail: string | null; required: boolean }
export interface GameFilesVerify { ok: boolean; checked: number; errors: string[]; warnings: string[] }
/** prod.keys and the game's NSP files found in the emulators' folders: paths only. */
export interface GameFilesSuggestions {
  keys: { path: string; source: string } | null;
  nsps: { path: string; part: "base" | "update" | "dlc"; source: string }[];
}

export class ApiError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

/** Said when the tracker can't be reached at all. The engines word it differently ("Failed to fetch" in WebView2,
 * "Load failed" in WKWebView), so the app says it one way on both. */
export const UNREACHABLE = "The tracker isn't responding. Check that Divine Pulse is still running.";

/** The message for a failed reply: the server's `detail` (a string, or FastAPI's list of validation errors), else
 * the status text, else the status code. */
export function errorDetail(data: unknown, status: number, statusText: string): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((d) => (d as { msg?: unknown })?.msg).filter((m): m is string => typeof m === "string" && !!m);
    if (messages.length) return messages.join("; ");
  }
  return statusText || `Request failed (${status})`;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(UNREACHABLE);
  }
  if (!res.ok) {
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      /* not JSON: the status text says it */
    }
    throw new ApiError(res.status === 404 && path.startsWith("/game-assets") ? "Not available" : errorDetail(data, res.status, res.statusText), res.status);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const enc = encodeURIComponent;

/** A deleted run that can be brought back. */
export interface DeletedRun {
  entry: string;
  name: string;
  deleted_at: string;
  unit_count: number;
  battle_count: number;
}

export const api = {
  runs: () => request<{ runs: RunSummary[]; active_run_id: string | null }>("GET", "/runs"),
  createRun: (name: string, copyFrom?: string, game: GameId = "fe3h") =>
    request<RunSummary>("POST", "/runs", { name, ...(copyFrom ? { copy_from: copyFrom } : {}), ...(game === "fe3h" ? {} : { game }) }),
  renameRun: (id: string, name: string) => request<void>("PATCH", `/runs/${enc(id)}`, { name }),
  setRunTags: (id: string, tags: string[]) => request<{ tags: string[] }>("PUT", `/runs/${enc(id)}/tags`, { tags }),
  /** `entry` is where the run went in Deleted runs: restoreRun(entry) undoes the delete. */
  deleteRun: (id: string) => request<{ entry: string }>("DELETE", `/runs/${enc(id)}`),
  deletedRuns: () => request<DeletedRun[]>("GET", "/runs/deleted"),
  /** Settings → Storage → Back up everything: every run with its battles (runs it couldn't read are in `skipped`). */
  backup: () => request<BackupFile>("GET", "/backup"),
  /** Each run of a backup as a run import: beside the runs here, or `replace` the run of the same name. */
  restoreBackup: (body: unknown, replace: boolean) =>
    request<RestoredBackup>("POST", `/backup/restore${replace ? "?replace=true" : ""}`, body),
  restoreRun: (entry: string) => request<RunSummary>("POST", `/runs/deleted/${enc(entry)}/restore`),
  eraseDeletedRun: (entry: string) => request<void>("DELETE", `/runs/deleted/${enc(entry)}`),
  activateRun: (id: string) => request<void>("POST", `/runs/${enc(id)}/activate`),

  /** The run's self-imposed rules, in order; saving replaces them all. */
  ruleset: (runId: string) => request<{ rules: Rule[] }>("GET", `/runs/${enc(runId)}/ruleset`),
  setRuleset: (runId: string, rules: Rule[]) => request<{ rules: Rule[] }>("PUT", `/runs/${enc(runId)}/ruleset`, { rules }),

  units: (runId: string) => request<Unit[]>("GET", `/runs/${enc(runId)}/units`),
  /** Change a unit's offense / defense type or which other stats count. */
  runEbst: (runId: string) => request<EbstConfig>("GET", `/runs/${enc(runId)}/ebst`),
  /** Apply to all units; `previous` is what it replaced, which restoreRunEbst puts back. */
  setRunEbst: (runId: string, body: EbstConfig) =>
    request<{ config: EbstConfig; previous: EbstBackup }>("PUT", `/runs/${enc(runId)}/ebst`, body),
  restoreRunEbst: (runId: string, previous: EbstBackup) =>
    request<EbstConfig>("PUT", `/runs/${enc(runId)}/ebst/restore`, previous),
  setUnitEbst: (runId: string, key: string, body: Partial<EbstConfig>) =>
    request<Unit>("PUT", `/runs/${enc(runId)}/units/${enc(key)}/ebst`, body),
  /** Replace the Roster marks of the units named ([] clears them); returns them as saved. */
  setMarks: (runId: string, marks: Record<string, string[]>) =>
    request<Unit[]>("PUT", `/runs/${enc(runId)}/marks`, { marks }),
  setUnitPlan: (runId: string, key: string, plan: UnitPlan) =>
    request<Unit>("PUT", `/runs/${enc(runId)}/units/${enc(key)}/plan`, plan),
  /** Plans for characters not on the roster yet, by Characters page key. */
  plans: (runId: string) => request<{ plans: Record<string, UnitPlan> }>("GET", `/runs/${enc(runId)}/plans`),
  setPlan: (runId: string, key: string, plan: UnitPlan) =>
    request<UnitPlan>("PUT", `/runs/${enc(runId)}/plans/${enc(key)}`, plan),
  gameFilesStatus: () => request<GameFilesStatus>("GET", "/game-assets/status"),
  scanGameFiles: (dump: string) => request<GameFilesScan>("POST", "/game-assets/scan", { dump }),
  importGameFiles: (dump: string) => request<{ job: GameAssetsJob }>("POST", "/game-assets/import", { dump }),
  verifyGameFiles: () => request<GameFilesVerify>("POST", "/game-assets/verify"),
  pickGameFilesFolder: () => request<{ path: string | null }>("POST", "/game-assets/pick-folder"),
  pickGameFilesNsps: () => request<{ paths: string[] }>("POST", "/game-assets/pick-nsps"),
  pickGameFilesKeys: () => request<{ path: string | null }>("POST", "/game-assets/pick-keys"),
  gameFilesSuggestions: () => request<GameFilesSuggestions>("GET", "/game-assets/suggestions"),
  importGameFilesNsps: (nsps: string[], keys: string, keepDumps?: string) => request<{ job: GameAssetsJob }>("POST", "/game-assets/import-nsps", { nsps, keys, keep_dumps: keepDumps }),
  removeGameFiles: () => request<void>("DELETE", "/game-assets"),
  settings: () => request<Settings>("GET", "/settings"),
  saveSettings: (s: SettingsInput) => request<Settings>("PUT", "/settings", s),
  games: () => request<GamesOverview>("GET", "/games"),
  update: () => request<UpdateStatus>("GET", "/update"),
  auto: () => request<AutoStatus>("GET", "/auto"),
  syncSave: () => request<void>("POST", "/auto/sync-save"),
  battle: () => request<{ battle: Battle | null }>("GET", "/battle"),
  battles: (runId: string) => request<Battle[]>("GET", `/runs/${enc(runId)}/battles`),
  /** Every run's finished battles in a few fields, for personal bests across runs (battleRecords.ts). */
  battleRecords: () => request<BattleSummary[]>("GET", "/battles/records"),
  exportRun: (runId: string) => request<Record<string, unknown>>("GET", `/runs/${enc(runId)}/export`),
  importRun: (body: unknown, options?: { name?: string; overwrite?: boolean }) => {
    const query = new URLSearchParams();
    if (options?.name) query.set("name", options.name);
    if (options?.overwrite) query.set("overwrite", "true");
    return request<RunSummary>("POST", "/runs/import" + (query.size ? "?" + query : ""), body);
  },
  exportBattles: (runId: string) => request<Record<string, unknown>>("GET", `/runs/${enc(runId)}/battles/export`),
  importBattles: (runId: string, body: unknown) => request<{ added: number; ids: string[] }>("POST", `/runs/${enc(runId)}/battles/import`, body),
  /** Takes these battles out of the history (Undo after an import); ids no longer there are skipped. */
  discardBattles: (runId: string, ids: string[]) => request<{ removed: number }>("POST", `/runs/${enc(runId)}/battles/discard`, { ids }),
  setBookmarks: (runId: string, id: string, bookmarks: BattleBookmark[]) =>
    request<{ bookmarks: BattleBookmark[] }>("PUT", `/runs/${enc(runId)}/battles/${enc(id)}/bookmarks`, { bookmarks }),
  /** Sets a recorded battle's note; an empty one clears it. */
  setNote: (runId: string, id: string, note: string) =>
    request<{ note: string | null }>("PUT", `/runs/${enc(runId)}/battles/${enc(id)}/note`, { note }),
  deleteBattle: (runId: string, id: string) => request<void>("DELETE", `/runs/${enc(runId)}/battles/${enc(id)}`),
  duplicateBattles: (runId: string) => request<DuplicateGroups>("GET", `/runs/${enc(runId)}/battles/duplicates`),
  resolveDuplicates: (runId: string, keep: string, discard: string[]) =>
    request<DuplicateGroups>("POST", `/runs/${enc(runId)}/battles/duplicates/resolve`, { keep, discard }),
  restoreBattles: (runId: string, ids: string[]) => request<DuplicateGroups>("POST", `/runs/${enc(runId)}/battles/restore`, { ids }),
  checkMemory: () => request<{ ok: boolean; message: string }>("GET", "/memory/check"),
  about: () => request<About>("GET", "/about"),
  openDataFolder: () => request<void>("POST", "/about/open-data-folder"),
  /** Settings → About → Copy problem report: version, platform, what the tracker found and recent log warnings, with
   * the home folder and user name hidden. The app sends it nowhere. */
  problemReport: () => request<{ text: string }>("GET", "/report"),
  /** How much disk space each part of the data folder and each run uses (Settings → Storage). */
  storage: () => request<StorageReport>("GET", "/storage"),
  saveBackups: () => request<SaveBackupStatus>("GET", "/save-backups"),
  openSaveBackups: () => request<void>("POST", "/save-backups/open"),
  takeSaveSnapshot: (save: string) => request<SaveSnapshot>("POST", "/save-backups/snapshots", { save }),
  restoreSaveSnapshot: (save: string, snapshot: string) =>
    request<{ restored: SaveSnapshot; kept: SaveSnapshot | null }>("POST", "/save-backups/restore", { save, snapshot }),
  deleteSaveSnapshot: (save: string, snapshot: string) => request<void>("POST", "/save-backups/delete", { save, snapshot }),
  /** Undo a delete: bring the snapshot back, for a short while after it was deleted. */
  undeleteSaveSnapshot: (save: string, snapshot: string) => request<SaveSnapshot>("POST", "/save-backups/undelete", { save, snapshot }),
};
