/**
 * What a runs comparison says, shared by the Compare runs window, its picture and its text (#642): the totals' rows,
 * how a figure is written, and the whole comparison as a Markdown table. Tested by scripts/test-compare-runs.mjs.
 */
import { clock } from "../../format";
import { markdownText } from "../../teamText";
import { FIGURES, type Comparison, type FigureKey, type RunTotals } from "./runComparison";

export const showFigure = (figure: FigureKey, value: number | null): string => value === null ? "—" : figure === "seconds" ? clock(value) : String(value);

export const TOTAL_ROWS: { label: string; value: (t: RunTotals) => string }[] = [
  { label: "Battles", value: (t) => String(t.battles) },
  { label: "Time in battle", value: (t) => clock(t.seconds) },
  { label: "Turns", value: (t) => showFigure("turns", t.turns) },
  { label: "Units lost", value: (t) => String(t.losses) },
  { label: "Level-ups", value: (t) => String(t.level_ups) },
  { label: "Flawless battles", value: (t) => String(t.flawless) },
];

/** The comparison as a Markdown table, a column per run, the best figure of a chapter in bold. */
export function comparisonText(names: readonly string[], { totals, top, chapters }: Comparison): string {
  const row = (label: string, cells: readonly string[]) => `| ${[label, ...cells].join(" | ")} |`;
  const lines = [
    row("", names.map(markdownText)),
    row("---", names.map(() => "---")),
    ...TOTAL_ROWS.map((r) => row(r.label, totals.map(r.value))),
    row("Top units by score", top.map((units) => units.map((u) => `${markdownText(u.name)} ${u.score}`).join(", ") || "—")),
  ];
  if (chapters.length) {
    const figures = FIGURES.map((f) => f.label.toLowerCase()).join(" / ");
    lines.push(row("**Chapter by chapter**", names.map(() => figures)));
    for (const c of chapters) {
      lines.push(row(markdownText(c.title), c.cells.map((cell, i) => (cell
        ? FIGURES.map(({ key }) => { const text = showFigure(key, cell[key]); return c.best[key][i] ? `**${text}**` : text; }).join(" / ")
        : "—"))));
    }
  }
  return lines.join("\n") + "\n";
}
