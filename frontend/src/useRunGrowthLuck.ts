import { useMemo } from "react";
import { useRunBattles } from "./runBattles";
import { runBattles } from "./components/battle/stats";
import { countedBattles } from "./components/battle/rosterRule";
import { luckByUnit, type Luck } from "./growthLuck";
import { useGrowthLookup } from "./useGrowthLookup";

/**
 * Every unit's level-up luck over the run's finished battles, by unit key. Null until the battles are read (or if
 * they couldn't be); read again when `version` changes, which is when a battle ends. The read is shared (runBattles.ts).
 */
export function useRunGrowthLuck(runId: string | null, version: number, rosterKeys: ReadonlySet<string>): Map<string, Luck> | null {
  const read = useRunBattles(runId, version);
  const battles = read.state === "ready" ? read.battles : null;
  const lookup = useGrowthLookup();
  return useMemo(() => (battles ? luckByUnit(countedBattles(runBattles(battles), rosterKeys), lookup) : null), [battles, rosterKeys, lookup]);
}
