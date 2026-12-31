/** What the Compare runs window has read of each picked run. A run being tracked is saved again and again while the
 * window is open: each save is read anew, and the last figures stay up until it arrives. No page, so it is tested on
 * its own (scripts/test-compare-runs.mjs). */

/** A run as last read, or that it could not be read; absent while the first read is on its way. */
export type ComparedRun<T> = { battles: T } | "error";

export function createComparedRuns<T>(fetch: (runId: string) => Promise<T>, changed: () => void) {
  const shown = new Map<string, ComparedRun<T>>();
  /** The version last asked for, and the number of the read whose answer is shown. */
  const asked = new Map<string, string>();
  const answered = new Map<string, number>();
  let reads = 0;
  return {
    get: (runId: string) => shown.get(runId),
    /** Reads the run unless this version of it was asked for already. */
    want(runId: string, version: string) {
      if (asked.get(runId) === version) return;
      asked.set(runId, version);
      const read = ++reads;
      fetch(runId).then(
        (battles) => {
          if (read < (answered.get(runId) ?? 0)) return; // a later read is shown already
          answered.set(runId, read);
          shown.set(runId, { battles });
          changed();
        },
        () => {
          // Figures already up stay up: the next save reads them again.
          if (asked.get(runId) !== version || (shown.has(runId) && shown.get(runId) !== "error")) return;
          shown.set(runId, "error");
          changed();
        },
      );
    },
    /** Forgets the reads that failed, so the next `want` asks again. */
    retry() {
      for (const [runId, run] of shown) {
        if (run !== "error") continue;
        shown.delete(runId);
        asked.delete(runId);
      }
      changed();
    },
  };
}
