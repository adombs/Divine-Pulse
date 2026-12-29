// The open run's battles, read once per battle version and shared by every Roster window that needs them. The store
// itself is in runBattlesStore.ts.
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { createRunBattles, LOADING, type RunBattles } from "./runBattlesStore";

export type { RunBattles } from "./runBattlesStore";

const shared = createRunBattles((runId) => api.battles(runId));

/**
 * The run's battles at this battle version, read once for every window that asks (null run: loading). `retry` reads
 * them again after a failure.
 */
export function useRunBattles(runId: string | null, version: number): RunBattles & { retry: () => void } {
  useEffect(() => { if (runId) shared.want(runId, version); }, [runId, version]);
  const value = useSyncExternalStore(
    shared.subscribe,
    () => (runId ? shared.get(runId, version) : LOADING),
    () => LOADING,
  );
  return { ...value, retry: () => { if (runId) shared.retry(runId, version); } };
}
