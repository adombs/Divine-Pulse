/**
 * Export Team's units as text for a forum post or a chat (#593): plain lines or Markdown, one block per unit with its
 * class, stats, skill ranks, gear, arts, abilities, masteries and battalion, under the run's name. Pure: Export Team
 * turns each unit into a TextUnit (names already tidied). Tested by scripts/test-team-text.mjs.
 */
export type TeamTextFormat = "text" | "markdown";

export interface TextUnit {
  name: string;
  className: string;
  bst: number;
  score: string;
  stats: [string, number][];
  skills: [string, string][];
  equipment: string[];
  spells: string[];
  arts: string[];
  abilities: string[];
  mastered: string[];
  /** The battalion's name, "" for none, null when not read yet (left out). */
  battalion: string | null;
  /** How the unit fell ("" while alive). */
  fell: string;
}

export interface TeamTextHeading { run: string; tags?: readonly string[]; chapter?: string | null }

const LISTS: [keyof TextUnit, string][] = [
  ["skills", "Skills"], ["equipment", "Equipment"], ["spells", "Spells"], ["arts", "Combat Arts"],
  ["abilities", "Abilities"], ["mastered", "Mastered"],
];

/** Markdown's own characters in a name, escaped so "Hilda*" or "_Linhardt_" stay as written. */
export const markdownText = (text: string) => text.replace(/([\\`*_~[\]|<>#])/g, "\\$1");
const md = markdownText;

function list(unit: TextUnit, key: keyof TextUnit): string[] {
  const value = unit[key];
  if (key === "skills") return (value as [string, string][]).map(([skill, rank]) => `${skill} ${rank}`);
  return value as string[];
}

function plainUnit(unit: TextUnit): string[] {
  const lines = [[unit.name, unit.className || "No class", `BST ${unit.bst}`, `Score ${unit.score}`].join(" · ")];
  lines.push(unit.stats.map(([label, value]) => `${label} ${value}`).join("  "));
  for (const [key, label] of LISTS) {
    const items = list(unit, key);
    if (items.length) lines.push(`${label}: ${items.join(", ")}`);
  }
  if (unit.battalion !== null) lines.push(`Battalion: ${unit.battalion || "none"}`);
  if (unit.fell) lines.push(unit.fell);
  return lines;
}

function markdownUnit(unit: TextUnit): string[] {
  const lines = [`### ${md(unit.name)}: ${md(unit.className || "No class")}`, `**BST** ${unit.bst} · **Score** ${unit.score}`, ""];
  // A list line, not a table: Discord shows a Markdown table as its raw characters.
  lines.push(`- **Stats:** ${unit.stats.map(([label, value]) => `${label} ${value}`).join(", ")}`);
  for (const [key, label] of LISTS) {
    const items = list(unit, key);
    if (items.length) lines.push(`- **${label}:** ${items.map(md).join(", ")}`);
  }
  if (unit.battalion !== null) lines.push(`- **Battalion:** ${unit.battalion ? md(unit.battalion) : "none"}`);
  if (unit.fell) lines.push(`- *${md(unit.fell)}*`);
  return lines;
}

/** The run's name, then its tags and chapter when it has any: the lines a copied text opens with. */
export function textHeading(heading: TeamTextHeading, format: TeamTextFormat): string[] {
  const about = [heading.tags?.length ? heading.tags.join(", ") : "", heading.chapter ?? ""].filter(Boolean).join(" · ");
  return format === "markdown"
    ? [`## ${md(heading.run)}`, ...(about ? [md(about)] : [])]
    : [heading.run, ...(about ? [about] : [])];
}

/** The team as one block of text, units in the order given, a blank line between them. */
export function teamAsText(heading: TeamTextHeading, units: readonly TextUnit[], format: TeamTextFormat): string {
  const blocks = units.map((unit) => (format === "markdown" ? markdownUnit(unit) : plainUnit(unit)).join("\n").trimEnd());
  return [textHeading(heading, format).join("\n"), ...blocks].join("\n\n") + "\n";
}
