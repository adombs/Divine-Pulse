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
