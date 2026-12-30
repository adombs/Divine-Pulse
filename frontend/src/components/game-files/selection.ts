import type { GameFilesSuggestions } from "../../api";

/** A pasted path as the file system knows it: without the quotes a copied path may carry ("C:\…" from Windows'
 * Copy as path, '/Users/…' from a shell) and, for a Mac path, without the backslashes Terminal puts before spaces
 * and other characters when a file is dragged into it ("/Users/me/FE3H\ Base.nsp"). */
export function cleanPath(path: string): string {
  const bare = path.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  return /^[/~]/.test(bare) ? bare.replace(/\\(.)/g, "$1") : bare;
}

/** Keep the first spelling of each path, in selection order (case and slashes aside, as Windows and macOS's own
 * disks ignore case). */
export function mergeNspPaths(existing: string[], incoming: string[]): string[] {
  const seen = new Set<string>();
  // Only new paths are cleaned: the selection already is, and a second pass would take a real backslash out.
  return [...existing, ...incoming.map(cleanPath)].filter((path) => {
    if (!path) return false;
    const key = path.replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A path as its folder and its file name, to show the long folder under the name without saying the name twice. */
export function splitPath(path: string): [folder: string, name: string] {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return at < 0 || at === path.length - 1 ? ["", path] : [path.slice(0, at) || path.slice(0, 1), path.slice(at + 1)];
}

/** "Eden", "Eden and Ryujinx": where suggested files came from, for the note beside them. */
function sources(names: string[]): string {
  const unique = [...new Set(names)];
  return unique.length > 1 ? `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}` : unique[0] ?? "";
}

/** What the NSP fields start from: the emulator's suggestions, but only for a field the player hasn't filled in.
 * `nspsFrom` and `keysFrom` name the emulator behind each field that was filled, or are null. */
export function suggestedStart(nsps: string[], keys: string, found: GameFilesSuggestions): {
  nsps: string[]; keys: string; nspsFrom: string | null; keysFrom: string | null;
} {
  const fillNsps = nsps.length === 0 && found.nsps.length > 0;
  const fillKeys = !keys.trim() && !!found.keys;
  return {
    nsps: fillNsps ? found.nsps.map((item) => item.path) : nsps,  // already the server's own paths: nothing to clean
    keys: fillKeys && found.keys ? found.keys.path : keys,
    nspsFrom: fillNsps ? sources(found.nsps.map((item) => item.source)) : null,
    keysFrom: fillKeys && found.keys ? found.keys.source : null,
  };
}
