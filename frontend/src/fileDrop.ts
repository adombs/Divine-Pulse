/**
 * Files dragged into the window: what a dropped export file is, and keeping a drop from replacing the app's page.
 * `kindOfExport` touches nothing, so it is tested on its own (scripts/test-file-drop.mjs).
 */
export type ExportKind = "run" | "battles" | "ruleset" | "plans";

const KINDS: Record<string, ExportKind> = {
  "divine-pulse-run": "run",
  "divine-pulse-battles": "battles",
  "divine-pulse-ruleset": "ruleset",
  "divine-pulse-plans": "plans",
};

/** What an export file holds, by its `format` (a bare list is a ruleset). Throws when it is none of them. */
export function kindOfExport(payload: unknown): ExportKind {
  if (Array.isArray(payload)) return "ruleset";
  const format = payload && typeof payload === "object" ? (payload as Record<string, unknown>).format : undefined;
  if (typeof format === "string" && Object.hasOwn(KINDS, format)) return KINDS[format];
  throw new Error("This isn't a file exported by Divine Pulse.");
}

export const carriesFiles = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes("Files");

/** Left alone, a webview opens a dropped file in place of the app. Returns the cleanup. */
export function blockFileNavigation(): () => void {
  const block = (event: DragEvent) => {
    if (!carriesFiles(event) || event.defaultPrevented) return;
    if (event.target instanceof HTMLInputElement && event.target.type === "file") return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
  };
  window.addEventListener("dragover", block);
  window.addEventListener("drop", block);
  return () => {
    window.removeEventListener("dragover", block);
    window.removeEventListener("drop", block);
  };
}
