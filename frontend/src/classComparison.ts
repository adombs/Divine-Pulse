/**
 * Two to four classes side by side (the Archive's Compare classes panel, CompareClasses.tsx): their growth rates, stat
 * boosts and base stats at once, with the best figure in each row marked. Which classes are picked is kept per run.
 * Nothing here touches the page, so it is tested on its own (scripts/test-class-comparison.mjs).
 */
import type { ClassStats, GameClass } from "./reference/types.ts";
import { bestMarks, MAX_COMPARED, MIN_COMPARED, togglePick, type CompareRow } from "./unitComparison.ts";

export { MAX_COMPARED, MIN_COMPARED, togglePick };

type StatKey = keyof ClassStats;

const STAT_ORDER: readonly StatKey[] = ["hp", "str", "mag", "dex", "spd", "lck", "def", "res", "cha", "mv"];
const STAT_NAME: Record<StatKey, string> = {
  hp: "HP", str: "Str", mag: "Mag", dex: "Dex", spd: "Spd", lck: "Lck", def: "Def", res: "Res", cha: "Cha", mv: "Mv",
};

export type ClassView = "growths" | "boosts" | "bases";

export interface ClassSection {
  id: ClassView;
  title: string;
  rows: CompareRow[];
}

const SECTION_TITLE: Record<ClassView, string> = { growths: "Growth rates", boosts: "Stat boosts", bases: "Base stats" };

/** How a figure reads in a view: growths and boosts are changes (+10, ·), bases are plain. */
export function classFigure(v: number, view: ClassView): string {
  if (view === "bases") return String(v);
  if (view === "growths") return v === 0 ? "·" : `${v > 0 ? "+" : ""}${v}%`;
  return v === 0 ? "·" : v > 0 ? `+${v}` : String(v);
}

/**
 * The three stat views for `classes`, in the order given: one row per stat (growth rates have no Mv) and a total of the
 * nine stats, each with its best figure marked (ties too; nothing when all are equal). Stat boosts carry the mounted
 * extras on hover; they don't count towards the marks.
 */
export function compareClasses(classes: readonly GameClass[]): ClassSection[] {
  const views: ClassView[] = ["growths", "boosts", "bases"];
  return views.map((view) => {
    const keys = STAT_ORDER.filter((k) => view !== "growths" || k !== "mv");
    const figure = (c: GameClass, k: StatKey) => (c[view] as Partial<ClassStats>)[k] ?? 0;
    const rows: CompareRow[] = keys.map((k) => {
      const values = classes.map((c) => figure(c, k));
      const best = bestMarks(values);
      return {
        id: `${view}-${k}`,
        label: STAT_NAME[k],
        cells: classes.map((c, i) => {
          const mounted = view === "boosts" ? c.mount_boosts[k] : undefined;
          return {
            value: values[i],
            // No change can still be the best of the row (beside losses): a 0 there, not a starred dot.
            text: (values[i] === 0 && best[i] ? "0" : classFigure(values[i], view)) + (mounted ? ` (${mounted > 0 ? "+" : ""}${mounted})` : ""),
            title: mounted ? `${mounted > 0 ? "+" : ""}${mounted} more while mounted` : undefined,
          };
        }),
        best,
      };
    });
    const totals = classes.map((c) => keys.filter((k) => k !== "mv").reduce((n, k) => n + figure(c, k), 0));
    rows.push({
      id: `${view}-total`,
      label: "Total",
      title: "Sum of the nine stats (Mv not included)",
      cells: totals.map((t) => ({ value: t, text: classFigure(t, view) })),
      best: bestMarks(totals),
    });
    return { id: view, title: SECTION_TITLE[view], rows };
  });
}

/** Where a run's picks are kept; one place for the Archive without a run. */
export const classPicksKey = (runId: string | null) => `divine-pulse-compare-classes:${runId ?? "no-run"}`;

/** The class names kept under classPicksKey that still exist (a story class hidden again is left out), at most MAX_COMPARED. */
export function readClassPicks(raw: string | null, known: readonly string[]): string[] {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  const names = saved.filter((n): n is string => typeof n === "string" && known.includes(n));
  return [...new Set(names)].slice(0, MAX_COMPARED);
}

/** The Classes tab with the Compare panel open: its own address (#/archive/classes/<class>?q=compare), so Back closes it. */
export const COMPARE_QUERY = "compare";
