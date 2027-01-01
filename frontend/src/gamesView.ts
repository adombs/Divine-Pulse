/** Settings > Games and emulators: the emulator path list and how a running program is described. Pure. */
import type { GamesOverview, RunningProgram } from "./api";

/** The list with `path` added: trimmed, and not twice (compared without case or the kind of slash). */
export function addPath(paths: string[], path: string): string[] {
  const p = path.trim().replace(/^"(.*)"$/, "$1").trim();
  if (!p) return paths;
  return paths.some((q) => samePath(q, p)) ? paths : [...paths, p];
}

export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.trim().replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  return norm(a) === norm(b);
}

export function samePaths(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}

/** How far each game is read, for the running program's line and the Games list. */
export const SUPPORT_TEXT: Record<GamesOverview["games"][number]["support"], { running: string; listed: string }> = {
  full: { running: "Divine Pulse reads this game.", listed: "Roster, battles and everything else" },
  roster: { running: "Divine Pulse reads this game's roster; battles aren't read yet.", listed: "Roster read live; battles aren't yet" },
  detect: { running: "Found, but this game isn't read yet: support is coming in Divine Pulse 2.0.", listed: "Found when running; reading it is coming in 2.0" },
};

/** "Fire Emblem Awakening on Citra (Nintendo 3DS)", or what is missing. */
export function describeRunning(r: RunningProgram, games: GamesOverview["games"]): { headline: string; detail: string } {
  const game = games.find((g) => g.id === r.game);
  const where = r.console_name ? `${r.name} (${r.console_name})` : r.name;
  if (!game) return { headline: `${where}: no supported game open`, detail: r.title ? `Window: ${r.title}` : "No window title to read the game from" };
  return { headline: `${game.name} on ${where}`, detail: SUPPORT_TEXT[game.support].running };
}
