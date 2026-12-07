/** Which tab a battle opens on. Tested by scripts/test-kept-choices.mjs. */
import { readKeptOne } from "./keptChoices.ts";

export const BATTLE_VIEWS = ["overview", "units", "more"] as const;
export type BattleTab = (typeof BATTLE_VIEWS)[number];
/** The tab last chosen on a recorded battle. */
export const BATTLE_TAB_KEY = "divine-pulse-battle-tab";

/**
 * A link at a unit opens Units and one at a unit's fall opens the Overview's replay. Otherwise a recorded battle opens
 * on the tab last chosen there (`raw`, as stored) and the live battle on the Overview.
 */
export function openingTab(opts: { at: string | null; fell: string | null; recording: boolean; raw: string | null }): BattleTab {
  if (opts.at && !opts.fell) return "units";
  if (opts.fell || !opts.recording) return "overview";
  return readKeptOne<BattleTab>(opts.raw, BATTLE_VIEWS, "overview");
}
