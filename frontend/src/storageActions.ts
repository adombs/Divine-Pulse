/** Settings > Storage's ways to free space: the question asked before erasing every run in Deleted runs. */
import { fileSize, plural } from "./format.ts";

export function eraseAllDeletedQuestion(runs: { name: string; battle_count: number }[], bytes: number): string {
  const battles = runs.reduce((n, r) => n + (r.battle_count || 0), 0);
  const what = runs.length === 1 ? `deleted run "${runs[0].name}"` : plural(runs.length, "deleted run");
  const withBattles = battles ? `, with ${plural(battles, "battle")},` : "";
  return `Erase ${what}${withBattles} for good? This frees about ${fileSize(bytes)}.\n\nThis can't be undone: ${runs.length === 1 ? "it" : "they"} can no longer be restored from Runs.`;
}
