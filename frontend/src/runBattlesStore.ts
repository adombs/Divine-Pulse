// The store behind useRunBattles (runBattles.ts): the open run's battles, read once per battle version and shared by
// every Roster window that needs them (Before battle, Compare units, Fallen, Recruitment) and the Growth card's luck.
// A failed read is its own state, so no window computes figures from an empty list.
import type { Battle } from "./api";

export type RunBattles =
  | { state: "loading" }
  | { state: "ready"; battles: Battle[] }
  | { state: "error" };

export const LOADING: RunBattles = { state: "loading" };
const ERROR: RunBattles = { state: "error" };

export interface RunBattlesStore {
  /** Read the run's battles for this version, unless they are read or being read already. */
  want(runId: string, version: number): void;
  /** Read them again after a failure. */
  retry(runId: string, version: number): void;
  /** What is known of the run's battles at this version (loading for any other run or version). */
  get(runId: string, version: number): RunBattles;
  subscribe(listener: () => void): () => void;
}

/** One shared copy: the latest run and version asked for. `fetch` is api.battles, or a stand-in in tests. */
export function createRunBattles(fetch: (runId: string) => Promise<Battle[]>): RunBattlesStore {
  let key: string | null = null;
  let value: RunBattles = LOADING;
  const listeners = new Set<() => void>();
  const keyOf = (runId: string, version: number) => `${runId}@${version}`;
  const publish = (asked: string, next: RunBattles) => {
    if (asked !== key) return;
    value = next;
    listeners.forEach((l) => l());
  };
  const load = (asked: string, runId: string) => {
    publish(asked, LOADING);
    fetch(runId).then((battles) => publish(asked, { state: "ready", battles }), () => publish(asked, ERROR));
  };
  return {
    want(runId, version) {
      const asked = keyOf(runId, version);
      if (asked === key) return;
      key = asked;
      load(asked, runId);
    },
    retry(runId, version) {
      const asked = keyOf(runId, version);
      if (asked !== key || value.state !== "error") return;
      load(asked, runId);
    },
    get(runId, version) {
      return keyOf(runId, version) === key ? value : LOADING;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
