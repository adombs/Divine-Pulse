// The active run's support points, read again whenever its units are (the server announces both the same way).
import { useEffect, useMemo, useState } from "react";
import { api, type SupportPoints, type Unit } from "./api";
import { supportPoints, type RunSupports } from "./reference/supportProgress";

/** The run's support points by pair; null until they are read, or when the game's never were. */
export function useRunSupports(runId: string | null, units: readonly Unit[]): RunSupports | null {
  const [read, setRead] = useState<{ runId: string; supports: SupportPoints[] | null } | null>(null);
  useEffect(() => {
    if (!runId) return;
    let live = true;
    // The page is the game's reference first: without the points it reads as it does without a run.
    api.supports(runId).then(({ supports }) => { if (live) setRead({ runId, supports }); }, () => { if (live) setRead(null); });
    return () => { live = false; };
  }, [runId, units]);
  return useMemo(() => (read && read.runId === runId ? supportPoints(read.supports) : null), [read, runId]);
}
