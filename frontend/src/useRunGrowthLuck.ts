import { useEffect, useMemo, useState } from "react";
import { api, type Battle } from "./api";
import { runBattles } from "./components/battle/stats";
import { countedBattles } from "./components/battle/rosterRule";
import { luckByUnit, type Luck } from "./growthLuck";
import { useGrowthLookup } from "./useGrowthLookup";

/**
 * Every unit's level-up luck over the run's finished battles, by unit key. Null until the battles are read (or if
 * they couldn't be); read again when `version` changes, which is when a battle ends.
 */
export function useRunGrowthLuck(runId: string | null, version: number, rosterKeys: ReadonlySet<string>): Map<string, Luck> | null {
  const [battles, setBattles] = useState<Battle[] | null>(null);
  const lookup = useGrowthLookup();
  useEffect(() => {
    let live = true;
    if (!runId) {
      setBattles(null);
      return () => { live = false; };
    }
    api.battles(runId).then((list) => { if (live) setBattles(list); }, () => { if (live) setBattles(null); });
    return () => { live = false; };
  }, [runId, version]);
  return useMemo(() => (battles ? luckByUnit(countedBattles(runBattles(battles), rosterKeys), lookup) : null), [battles, rosterKeys, lookup]);
}
