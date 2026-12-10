/**
 * A run's fallen: every unit it lost, in the order they fell, with where and when, who struck the blow, the level and
 * class they had in that battle, and how many battles they fought before it. Manual deaths and deaths outside a recorded
 * battle are listed with what is known, after the rest. Pure, so it is tested on its own (scripts/test-fallen.mjs);
 * the Roster's Fallen window shows it.
 */
import type { Battle, Unit } from "./api";

export interface FallenEntry {
  unit: Unit;
  /** The recorded battle it fell in, when there is one the run still has. */
  battle: Battle | null;
  /** That battle's name, else the name the death kept ("" when none). */
  where: string;
  turn: number | null;
  by: string | null;
  /** Level and class in that battle, when it recorded them. */
  level: number | null;
  className: string | null;
  /** Finished battles it fought before falling (all of them, for a death outside a recorded battle). */
  battlesBefore: number;
  manual: boolean;
}

/** How the page names a battle (battle/scenarios.ts `battleName`), passed in to keep this pure. */
export type NameBattle = (battle: Battle) => { title: string };

/** Every fallen unit, in the order they fell: by the battle's start, then turn; the rest by when they were marked. */
export function fallenList(units: readonly Unit[], battles: readonly Battle[], name: NameBattle): FallenEntry[] {
  const byId = new Map(battles.map((b) => [b.id, b] as const));
  const finished = battles.filter((b) => b.ended_at && !b.active);
  const entries = units.filter((u) => u.death).map((u): FallenEntry => {
    const d = u.death!;
    const battle = d.battle_id ? byId.get(d.battle_id) ?? null : null;
    const there = battle?.units.find((x) => x.key === u.key) ?? null;
    const fought = finished.filter((b) => b.id !== battle?.id && b.units.some((x) => x.key === u.key && !x.guest));
    return {
      unit: u,
      battle,
      where: battle ? name(battle).title : d.battle_name,
      turn: d.turn,
      by: d.by,
      level: there?.level ?? null,
      className: there?.class_name || null,
      battlesBefore: battle ? fought.filter((b) => b.started_at < battle.started_at).length : fought.length,
      manual: d.manual,
    };
  });
  const order = (e: FallenEntry) => e.battle?.started_at ?? "";
  return entries.sort((a, b) =>
    Number(!a.battle) - Number(!b.battle)
    || order(a).localeCompare(order(b))
    || (a.turn ?? Infinity) - (b.turn ?? Infinity)
    || (a.unit.death!.step ?? Infinity) - (b.unit.death!.step ?? Infinity)
    || (a.unit.death!.at || "").localeCompare(b.unit.death!.at || "")
    || a.unit.name.localeCompare(b.unit.name));
}

/** Where and how, in a line: "Chapter 3: The Magdred Ambush, turn 4, to Bandit 3". */
export function fallenLine(e: FallenEntry): string {
  if (!e.battle && !e.where) return e.manual ? "Marked as fallen" : "Fell outside a recorded battle";
  return `${e.where || "A battle"}${e.turn !== null ? `, turn ${e.turn}` : ""}${e.by ? `, to ${e.by}` : ""}`;
}
