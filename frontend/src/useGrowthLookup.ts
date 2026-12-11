import { useMemo } from "react";
import { growthLookup, type GrowthLookup } from "./growthLuck";
import { useReference } from "./reference/types";
import { useSpoiler } from "./spoilers";

/** The reference's growths and caps for the luck numbers; story classes only count once the player has chosen to see them. */
export function useGrowthLookup(): GrowthLookup {
  const ref = useReference();
  const [showStoryClasses] = useSpoiler("storyClasses");
  return useMemo(() => growthLookup(ref, showStoryClasses), [ref, showStoryClasses]);
}
