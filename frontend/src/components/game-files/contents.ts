import type { GameFilesContent, GameFilesStatus } from "../../api";

export interface ContentRow { id: string; name: string; present: boolean; note: string }
/** What an import holds, each part with what it says, and what reprocessing would add (when the importer is newer). */
export function importContents(status: Pick<GameFilesStatus, "contents" | "outdated">): { rows: ContentRow[]; adds: string[]; outdated: boolean } {
  const outdated = !!status.outdated;
  const parts: GameFilesContent[] = status.contents ?? [];
  const rows = parts.map((part) => ({
    id: part.id, name: part.name, present: part.present,
    note: part.present ? part.detail ?? "Included" : outdated ? "Reprocess adds it" : "Not found in your game files",
  }));
  const adds = outdated ? parts.filter((part) => !part.present).map((part) => part.name) : [];
  return { rows, adds, outdated };
}

/** The line in place of the bare warning: "Reprocess adds: Thunder music, Map art." */
export function reprocessLine(adds: readonly string[]): string {
  if (!adds.length) return "Reprocess to update the game data.";
  return `Reprocess adds: ${adds.join(", ")}.`;
}

/** Check files' findings in one part of the import: how many, and the first of them. */
export interface CheckedPart { id: string; name: string; errors: number; warnings: number; items: string[] }
/** Check files' answer; `parts` is absent when the check couldn't run (and from older servers). */
export interface CheckedFiles { ok: boolean; checked: number; errors: string[]; warnings: string[]; parts?: CheckedPart[] }

const count = (n: number, noun: string) => `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What Check files found, in a line: which parts have problems and what to do, or that all is well. */
export function checkLine(result: CheckedFiles): string {
  const checked = `${count(result.checked, "file")} checked`;
  if (result.ok) return result.warnings.length ? `${checked}: nothing missing or damaged. Some notes are below.` : `${checked}: nothing missing or damaged.`;
  const broken = (result.parts ?? []).filter((part) => part.errors > 0);
  if (!broken.length) return `${checked}: the check failed.`;
  const problems = broken.reduce((n, part) => n + part.errors, 0);
  return `${checked}: ${count(problems, "problem")} in ${list(broken.map((part) => part.name))}. Reprocess to replace the files.`;
}

/** "3 problems, 1 note" beside a part's name. */
export function partNote(part: CheckedPart): string {
  return [part.errors && count(part.errors, "problem"), part.warnings && count(part.warnings, "note")].filter(Boolean).join(", ");
}

/** The findings a part doesn't list, "" for none. */
export function moreFindings(part: CheckedPart): string {
  const more = part.errors + part.warnings - part.items.length;
  return more > 0 ? `and ${more.toLocaleString("en")} more` : "";
}
