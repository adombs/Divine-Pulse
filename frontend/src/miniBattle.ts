/**
 * The mini battle window (#344): a small window that stays above the game, with what a player glances at while
 * playing. What it shows, worked out from the live battle; components/battle/MiniBattle.tsx draws it.
 */
import type { AtRisk, Battle, BattleUnit, LogEntry } from "./api";

/** How many of the log's last rows it shows. */
export const MINI_LOG_ROWS = 4;

/** Whether this page is the mini window's (the desktop app opens it at /?mini=1). */
export function isMiniWindow(search: string): boolean {
  return new URLSearchParams(search).has("mini");
}

/** A replay step's phase (battle/map.ts PHASE) and a log row's (0 player, 1 enemy, 2 any other army). */
const STEP_PHASE: Record<number, string> = { 0: "Player Phase", 1: "Enemy Phase", 2: "Ally Phase", 3: "Other Phase" };
const LOG_PHASE: Record<number, string> = { 0: "Player Phase", 1: "Enemy Phase", 2: "Other Phase" };

/** The phase now: the last replay step's, else the last log row that names one. Null when neither does. */
export function currentPhase(battle: Pick<Battle, "map_steps" | "log">): string | null {
  const step = battle.map_steps?.[battle.map_steps.length - 1];
  if (step && STEP_PHASE[step.phase]) return STEP_PHASE[step.phase];
  for (let i = battle.log.length - 1; i >= 0; i--) {
    const phase = battle.log[i].phase;
    if (phase !== null && phase !== undefined && LOG_PHASE[phase]) return LOG_PHASE[phase];
  }
  return null;
}

export interface MiniUnit {
  unit: BattleUnit;
  risk?: AtRisk;
}

export interface MiniView {
  turn: number | null;
  phase: string | null;
  /** Divine Pulse charges left, or null while they aren't read (then `pulsesUsed` stands in). */
  charges: number | null;
  pulsesUsed: number;
  /** Your units in the battle: on the map first, most at risk first, then those that fell or left. */
  units: MiniUnit[];
  /** The log's last rows, newest first. */
  log: LogEntry[];
}

export function miniView(battle: Battle): MiniView {
  const risks = new Map((battle.outlook?.at_risk ?? []).map((r, i) => [r.key, { r, i }]));
  const onMap = (u: BattleUnit) => u.on_map && !(u.hp !== null && u.hp <= 0);
  const fielded = battle.units.filter((u) => !u.adjutant_of);
  const order = (u: BattleUnit) => (onMap(u) ? (risks.has(u.key) ? risks.get(u.key)!.i : 1000) : 2000);
  const units = fielded
    .map((unit, index) => ({ unit, index }))
    .sort((a, b) => order(a.unit) - order(b.unit) || a.index - b.index)
    .map(({ unit }) => ({ unit, ...(risks.has(unit.key) ? { risk: risks.get(unit.key)!.r } : {}) }));
  return {
    turn: battle.turn,
    phase: currentPhase(battle),
    charges: battle.divine_pulse_charges,
    pulsesUsed: battle.divine_pulses,
    units,
    log: battle.log.slice(-MINI_LOG_ROWS).reverse(),
  };
}
