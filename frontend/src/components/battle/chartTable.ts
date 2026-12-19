/** The numbers behind the More stats charts as a table, and a one-line summary of each chart for screen readers.
 * Pure: unit names come from `name`, so it runs without the page. */

export interface TableSeries {
  label: string;
}

/** A unit's cell holds its id (the page shows its name as a link); every other cell is text. */
export type Cell = { unit: string } | string;

export interface ChartTable {
  head: string[];
  body: Cell[][];
}

export interface TurnValues {
  turn: number;
  values: number[];
}

export interface UnitValues {
  id: string;
  values: number[];
  of?: number;
  note?: string;
}

export interface MirrorValues {
  id: string;
  left: number;
  right: number;
}

/** How a per-turn series reads: `sum` adds up over the turns (damage, fights), `level` is a count at each turn
 * (units standing, HP left). */
export type TurnKind = "sum" | "level";

/** Whole numbers as they are, others to one decimal. */
export const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function turnTable(rows: TurnValues[], series: TableSeries[]): ChartTable {
  return { head: ["Turn", ...series.map((s) => s.label)], body: rows.map((r) => [String(r.turn), ...r.values.map(num)]) };
}

/** One row per unit; a note (`12 / 30`, `+5 · 2 levels`) replaces the value when there is a single series. With
 * several series a Total column follows them. */
export function unitTable(rows: UnitValues[], series: TableSeries[]): ChartTable {
  const total = series.length > 1;
  return {
    head: ["Unit", ...series.map((s) => s.label), ...(total ? ["Total"] : [])],
    body: rows.map((r) => [
      { unit: r.id },
      ...(series.length === 1 && r.note !== undefined ? [r.note] : r.values.map(num)),
      ...(total ? [num(r.values.reduce((n, v) => n + v, 0))] : []),
    ]),
  };
}

/** The right-hand series first, as the legend reads. */
export function mirrorTable(rows: MirrorValues[], left: TableSeries, right: TableSeries): ChartTable {
  return { head: ["Unit", right.label, left.label], body: rows.map((r) => [{ unit: r.id }, num(r.right), num(r.left)]) };
}

const lower = (s: TableSeries) => s.label.toLowerCase();

/** "Turns 1 to 8. Dealt: 120 in all, most on turn 3 (40). Taken: …" or, for levels, "Yours: 10 on turn 1, 7 on turn 8,
 * lowest 6 on turn 5." A level's lowest point is named only when it is below where it ends. */
export function turnSummary(rows: TurnValues[], series: TableSeries[], kind: TurnKind = "sum"): string {
  if (!rows.length) return "No turns.";
  const first = rows[0].turn;
  const last = rows[rows.length - 1].turn;
  const span = first === last ? `Turn ${first}.` : `Turns ${first} to ${last}.`;
  const parts = series.map((s, k) => {
    const values = rows.map((r) => r.values[k] ?? 0);
    if (kind === "sum") {
      const all = values.reduce((n, v) => n + v, 0);
      if (!all) return `${s.label}: none.`;
      const top = values.indexOf(Math.max(...values));
      return `${s.label}: ${num(all)} in all, most on turn ${rows[top].turn} (${num(values[top])}).`;
    }
    const low = values.indexOf(Math.min(...values));
    const ends = `${s.label}: ${num(values[0])} on turn ${first}, ${num(values[values.length - 1])} on turn ${last}`;
    return low > 0 && values[low] < values[values.length - 1] ? `${ends}, lowest ${num(values[low])} on turn ${rows[low].turn}.` : `${ends}.`;
  });
  return [span, ...parts].join(" ");
}

const TOP = 3;

/** "5 units: Felix 12, Dimitri 9, Ashe 4 and 2 more." in the chart's own order (each chart is sorted already: most
 * first, or lowest HP first). */
export function unitSummary(rows: UnitValues[], series: TableSeries[], name: (id: string) => string): string {
  if (!rows.length) return "No units.";
  const count = rows.length === 1 ? "1 unit" : `${rows.length} units`;
  const shown = rows.slice(0, TOP).map((r) => {
    const value = series.length === 1 && r.note !== undefined ? r.note : num(r.values.reduce((n, v) => n + v, 0));
    return `${name(r.id)} ${value}`;
  });
  const more = rows.length > TOP ? ` and ${rows.length - TOP} more` : "";
  return `${count}: ${shown.join(", ")}${more}.`;
}

/** "6 units. Most dealt: Felix 40. Most taken: Dedue 31." */
export function mirrorSummary(rows: MirrorValues[], left: TableSeries, right: TableSeries, name: (id: string) => string): string {
  if (!rows.length) return "No units.";
  const count = rows.length === 1 ? "1 unit." : `${rows.length} units.`;
  const most = (pick: (r: MirrorValues) => number, s: TableSeries) => {
    const top = rows.reduce((a, b) => (pick(b) > pick(a) ? b : a));
    return pick(top) > 0 ? `Most ${lower(s)}: ${name(top.id)} ${num(pick(top))}.` : `None ${lower(s)}.`;
  };
  return [count, most((r) => r.right, right), most((r) => r.left, left)].join(" ");
}

/** A point of the Outlook chart (api.ts `TrendPoint`): the outlook and each side's share of HP, 0 to 1. */
export interface OutlookValues {
  t: number;
  chance: number;
  army_hp: number | null;
  enemy_hp: number | null;
}

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

/** The number in a turn event's text ("Turn 3"). */
const turnOf = (text: string) => Number(text.match(/Turn (\d+)/)?.[1] ?? NaN);

/** The Outlook chart as a table: the start, the start of each turn, and the end, with the outlook and (once tracked)
 * each side's HP. `turns` are the battle's turn events. */
export function outlookTable(trend: readonly OutlookValues[], turns: readonly { t: number; text: string }[]): ChartTable {
  if (!trend.length) return { head: ["When", "Outlook"], body: [] };
  const hp = trend.some((p) => p.army_hp !== null || p.enemy_hp !== null);
  const at = (t: number) => trend.reduce((found, p) => (p.t <= t ? p : found), trend[0]);
  const row = (when: string, p: OutlookValues): Cell[] => [when, pct(p.chance), ...(hp ? [pct(p.army_hp), pct(p.enemy_hp)] : [])];
  const marks = turns.map((e) => ({ t: e.t, turn: turnOf(e.text) })).filter((m) => Number.isFinite(m.turn));
  return {
    head: ["When", "Outlook", ...(hp ? ["Your HP", "Their HP"] : [])],
    body: [row("Start", trend[0]), ...marks.map((m) => row(`Turn ${m.turn}`, at(m.t))), row("End", trend[trend.length - 1])],
  };
}

/** The Outlook chart in a sentence: where it started and ended, its lowest when it dipped below the end, and each
 * side's HP from first to last reading. */
export function outlookSummary(trend: readonly OutlookValues[]): string {
  if (!trend.length) return "No outlook recorded.";
  const first = trend[0];
  const last = trend[trend.length - 1];
  const low = trend.reduce((m, p) => (p.chance < m.chance ? p : m), first);
  const parts = [`Outlook ${pct(first.chance)} to ${pct(last.chance)}${Math.round(low.chance * 100) < Math.round(Math.min(first.chance, last.chance) * 100) ? `, lowest ${pct(low.chance)}` : ""}.`];
  for (const [label, pick] of [["Your HP", (p: OutlookValues) => p.army_hp], ["Their HP", (p: OutlookValues) => p.enemy_hp]] as const) {
    const seen = trend.map(pick).filter((v): v is number => v !== null);
    if (seen.length) parts.push(`${label} ${pct(seen[0])} to ${pct(seen[seen.length - 1])}.`);
  }
  return parts.join(" ");
}
