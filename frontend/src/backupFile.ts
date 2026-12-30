/** A chosen backup file (Settings → Storage → Restore from a backup), checked before anything is asked or restored. */
import type { BackupFile } from "./api";
import { normalize } from "./fuzzy.ts";

export interface BackupRun {
  name: string;
  battles: number;
  /** A run here already has this name. */
  here: boolean;
}

/** The backup in `text`, or an Error saying in the player's words what is wrong with the file. */
export function readBackup(text: string): BackupFile {
  let file: Partial<Omit<BackupFile, "version" | "format">> & { format?: unknown; version?: unknown } | null;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("It isn't a Divine Pulse backup.");
  }
  if (file?.format === "divine-pulse-run") throw new Error("It holds a single run. Import it on the Runs page.");
  if (file?.format !== "divine-pulse-backup" || !Array.isArray(file.runs)) throw new Error("It isn't a Divine Pulse backup.");
  if (file.version !== 1) throw new Error("A newer version of Divine Pulse made it. Update Divine Pulse to restore it.");
  if (!file.runs.length) throw new Error("There are no runs in it.");
  return file as BackupFile;
}

/** What the backup holds, for the list in the question. A damaged run is listed too: the server skips it and says so. */
export function backupRuns(file: BackupFile, namesHere: readonly string[]): BackupRun[] {
  const here = new Set(namesHere.map(normalize));
  return (file.runs as unknown[]).map((item) => {
    const { run, battles } = (item && typeof item === "object" ? item : {}) as { run?: { name?: unknown } | null; battles?: unknown };
    const name = typeof run?.name === "string" && run.name.trim() ? run.name : "Unnamed run";
    return { name, battles: Array.isArray(battles) ? battles.length : 0, here: here.has(normalize(name)) };
  });
}

/** "Divine Pulse backup 2026-12-29.json", by the player's own calendar. */
export function backupFileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `Divine Pulse backup ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}
