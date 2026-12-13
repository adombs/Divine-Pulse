import { useEffect, useMemo, useState } from "react";
import { api, type Battle } from "./api";
import { runBattles } from "./components/battle/stats";
import { countedBattles } from "./components/battle/rosterRule";
import { luckByUnit, type Luck } from "./growthLuck";
import { useGrowthLookup } from "./useGrowthLookup";

/** The run's battles, read again when `version` changes (when a battle ends). Null until read, or if they couldn't be. */
export function useRunBattles(runId: string | null, version: number): Battle[] | null {
  const [battles, setBattles] = useState<Battle[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!runId) {
      setBattles(null);
      return () => { live = false; };
    }
    api.battles(runId).then((list) => { if (live) setBattles(list); }, () => { if (live) setBattles(null); });
    return () => { live = false; };
  }, [runId, version]);
  return battles;
}

/** Every unit's level-up luck over the run's finished battles (`useRunBattles`), by unit key; null while they're read. */
export function useRunGrowthLuck(battles: Battle[] | null, rosterKeys: ReadonlySet<string>): Map<string, Luck> | null {
  const lookup = useGrowthLookup();
  return useMemo(() => (battles ? luckByUnit(countedBattles(runBattles(battles), rosterKeys), lookup) : null), [battles, rosterKeys, lookup]);
}
