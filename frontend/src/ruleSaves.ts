/** Saving a ruleset as it is changed, one save at a time. Every save sends the whole list, so changes made while one is
 * on its way go together in the next, and an answer never puts an older list back over a newer one. No page, so it is
 * tested on its own (scripts/test-ruleset.mjs). */
import type { Rule } from "./ruleset";

export function createRuleSaves(save: (rules: Rule[]) => Promise<Rule[]>, show: (rules: Rule[]) => void, failed: (error: Error) => void) {
  /** As shown, as last known to be saved, and as waiting to be saved. */
  let shown: Rule[] | null = null;
  let saved: Rule[] | null = null;
  let waiting: Rule[] | null = null;
  let running = false;
  let changes = 0;
  /** Told whether the list holding their change was saved. */
  let asking: ((ok: boolean) => void)[] = [];
  const run = async () => {
    running = true;
    while (waiting) {
      const next: Rule[] = waiting;
      waiting = null;
      const told = asking;
      asking = [];
      try {
        saved = await save(next);
        if (!waiting) show((shown = saved));
        told.forEach((tell) => tell(true));
      } catch (error) {
        // A newer list is waiting and holds this change too: it is the one to report on.
        if (waiting) { asking = [...told, ...asking]; continue; }
        if (saved) show((shown = saved));
        failed(error as Error);
        told.forEach((tell) => tell(false));
      }
    }
    running = false;
  };
  return {
    /** The rules as shown now, for an Undo that runs after other changes. */
    current: () => shown,
    /** Shows the change at once and saves it, going back to what is saved if it can't be. Answers whether it was saved. */
    commit(next: Rule[]): Promise<boolean> {
      changes += 1;
      waiting = next;
      show((shown = next));
      const saving = new Promise<boolean>((tell) => { asking.push(tell); });
      if (!running) void run();
      return saving;
    },
    /** Call before reading the rules; the function it returns takes the answer, dropped if they were changed since. */
    reading() {
      const at = changes;
      return (rules: Rule[]) => {
        if (running || at !== changes) return;
        saved = rules;
        show((shown = rules));
      };
    },
  };
}
