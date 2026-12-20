/**
 * What changed for a unit since the run's last battle started: the roster as it stood then (the battle's
 * roster_snapshot) against the unit now. Skill ranks, class, new masteries, items gained and gone, and stat changes
 * that didn't come from that battle's level-ups (a stat booster). Only gains: ranks and stats don't drop in the game, so
 * a drop is a misread. Pure, so it is tested on
 * its own (scripts/test-since-last-battle.mjs); the Roster's unit card and Before battle show it.
 */
import type { Battle, InventoryItem, Unit, ValueKey } from "../../api";
import { LABELS, VALUE_KEYS } from "../../api";
import { SKILL_KEYS, SKILL_LABEL, type SkillKey } from "../../reference/types";
import { runBattles } from "../battle/stats";

export interface SinceLastBattle {
  /** The battle compared against. */
  battle: Battle;
  /** Not in the army when that battle started. */
  joined: boolean;
  cls: { from: string; to: string } | null;
  skills: { skill: SkillKey; from: string; to: string }[];
  mastered: string[];
  /** Stat changes that the battle's own level-ups don't explain. */
  outside: { key: ValueKey; delta: number }[];
  gained: string[];
  gone: string[];
}

/** The run's last finished battle, when it kept the roster as it stood at its start; null otherwise. */
export function lastBattleWithRoster(battles: readonly Battle[]): Battle | null {
  const last = runBattles([...battles])[0];
  return last?.roster_snapshot ? last : null;
}

/** Skill ranks in order; a rank only ever goes up in the game, so a drop is a misread and isn't shown. */
const RANKS = ["E", "E+", "D", "D+", "C", "C+", "B", "B+", "A", "A+", "S", "S+"];
const rankUp = (from: string, to: string) => RANKS.indexOf(to) > RANKS.indexOf(from) && RANKS.indexOf(from) >= 0;

const CARRIED = new Set<InventoryItem["kind"]>(["weapon", "item", "equipment"]);

/** Names carried, as many times as carried. Spells are learned, not carried, so they're left out. */
function carried(items: readonly InventoryItem[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const i of items) if (CARRIED.has(i.kind)) out.set(i.name, (out.get(i.name) ?? 0) + 1);
  return out;
}

/** Each name `a` has more of than `b`, once per extra copy, in `a`'s order. */
function minus(a: Map<string, number>, b: Map<string, number>): string[] {
  const out: string[] = [];
  for (const [name, n] of a) for (let k = (b.get(name) ?? 0); k < n; k++) out.push(name);
  return out;
}

/**
 * What changed for `unit` since `battle` started. Null when the battle kept no roster, or when nothing changed. A
 * unit that joined since has `joined` and nothing else to compare.
 */
export function sinceLastBattle(unit: Unit, battle: Battle | null): SinceLastBattle | null {
  const snapshot = battle?.roster_snapshot;
  if (!battle || !snapshot) return null;
  const was = snapshot[unit.key] ?? Object.values(snapshot).find((u) => u.key === unit.key);
  const empty = { battle, joined: false, cls: null, skills: [], mastered: [], outside: [], gained: [], gone: [] };
  if (!was) return { ...empty, joined: true };

  const cls = was.class_name && unit.class_name && was.class_name !== unit.class_name ? { from: was.class_name, to: unit.class_name } : null;

  const skills: SinceLastBattle["skills"] = [];
  if (was.skills && unit.skills) {
    for (const skill of SKILL_KEYS) {
      const from = was.skills[skill]?.rank;
      const to = unit.skills[skill]?.rank;
      if (from && to && rankUp(from, to)) skills.push({ skill, from, to });
    }
  }

  const mastered = was.mastered_classes && unit.mastered_classes ? unit.mastered_classes.filter((c) => !was.mastered_classes!.includes(c)) : [];

  // Base values leave out what abilities add, so equipping an item doesn't count; the battle's own gains are its
  // level-ups (now - start, on screen, for the unit as it fought).
  const fought = battle.units.find((u) => u.key === unit.key && !u.guest);
  const outside: SinceLastBattle["outside"] = [];
  if (was.base_values && unit.base_values) {
    for (const key of VALUE_KEYS) {
      if (key === "mv") continue;
      const total = (unit.base_values[key] ?? 0) - (was.base_values[key] ?? 0);
      const inBattle = fought ? (fought.now?.[key] ?? 0) - (fought.start?.[key] ?? 0) : 0;
      // A class change moves base values by the classes' own modifiers too, so only a clean change is shown. Outside
      // battle, stats only go up (boosters, a meal's bonus); a drop is the battle's on-screen buffs, not a change.
      const delta = total - inBattle;
      if (delta > 0 && !cls) outside.push({ key, delta });
    }
  }

  const before = was.inventory ? carried(was.inventory) : null;
  const after = unit.inventory ? carried(unit.inventory) : null;
  const gained = before && after ? minus(after, before) : [];
  const gone = before && after ? minus(before, after) : [];

  const out = { ...empty, cls, skills, mastered, outside, gained, gone };
  return cls || skills.length || mastered.length || outside.length || gained.length || gone.length ? out : null;
}

/** The changes as short parts, for one line: "Sword C → C+", "class Fighter → Mercenary", "Str +2", "new: Steel Sword". */
export function describeSince(s: SinceLastBattle): string[] {
  if (s.joined) return ["Joined the army"];
  const parts: string[] = [];
  if (s.skills.length) parts.push(s.skills.map((r) => `${SKILL_LABEL[r.skill]} ${r.from} → ${r.to}`).join(", "));
  if (s.cls) parts.push(`class ${s.cls.from} → ${s.cls.to}`);
  if (s.mastered.length) parts.push(`mastered ${s.mastered.join(", ")}`);
  if (s.outside.length) parts.push(`${s.outside.map((o) => `${LABELS[o.key]} ${o.delta > 0 ? "+" : ""}${o.delta}`).join(", ")} outside battle`);
  if (s.gained.length) parts.push(`new: ${s.gained.join(", ")}`);
  if (s.gone.length) parts.push(`gone: ${s.gone.join(", ")}`);
  return parts;
}
