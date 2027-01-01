/**
 * What the Archive's tables share to compare up to four rows side by side (classes, weapons, battalions): the picks,
 * kept per run, the window's own address, so Back closes it, and the tick, button and column heading.
 */
import { useState } from "react";
import { CONCEPT_ICON } from "../../icons/concepts";
import { MAX_COMPARED, readClassPicks as readPicks, togglePick } from "../../classComparison";
import { keepChoice, storedRaw } from "../../keptChoices";
import { useNav } from "../../nav";
import { toHash, type Route } from "../../routes";
import { Icon } from "../Icon";

/** The address this app session last opened a Compare window at, so closing it can step back instead of adding an entry. */
let comparePushed: string | null = null;

export interface Comparing {
  picks: string[];
  setPicks: (next: string[]) => void;
  toggle: (pick: string) => void;
  /** Whether a pick can't be added: four are ticked already. */
  blocked: (pick: string) => boolean;
  /** Opens the window, with one more pick when given (a card's Compare). */
  open: (pick?: string) => void;
  close: () => void;
}

/** `known`: every pick there is; others kept from before are left out. `at` and `without`: the table's address with and without the window. */
export function useComparing(key: string, known: readonly string[], at: Route, without: Route): Comparing {
  const nav = useNav();
  const [kept, setKept] = useState(() => ({ key, picks: readPicks(storedRaw(key), known) }));
  const picks = kept.key === key ? kept.picks.filter((n) => known.includes(n)) : readPicks(storedRaw(key), known);
  const setPicks = (next: string[]) => {
    keepChoice(key, next);
    setKept({ key, picks: next });
  };
  return {
    picks,
    setPicks,
    toggle: (pick) => setPicks(togglePick(picks, pick)),
    blocked: (pick) => picks.length >= MAX_COMPARED && !picks.includes(pick),
    open: (pick) => {
      if (pick !== undefined && !picks.includes(pick)) setPicks(togglePick(picks, pick));
      comparePushed = toHash(at);
      nav.go(at);
    },
    close: () => {
      if (comparePushed === toHash(nav.route) && nav.canBack) {
        comparePushed = null;
        nav.back();
      } else nav.go(without, { replace: true });
    },
  };
}

export function CompareButton({ comparing, title }: { comparing: Comparing; title: string }) {
  const n = comparing.picks.length;
  return (
    <button type="button" className="btn small class-compare-open" onClick={() => comparing.open()} title={title}>
      <Icon name={CONCEPT_ICON.compare} /> Compare{n ? ` (${n})` : ""}
    </button>
  );
}

export const CompareHead = () => <th className="class-compare-col" scope="col"><span className="sr-only">Compare</span></th>;

/** A row's tick. `what`: the rows' plural, for why a fifth can't be ticked. */
export function CompareTick({ comparing, pick, name, what }: { comparing: Comparing; pick: string; name: string; what: string }) {
  const blocked = comparing.blocked(pick);
  return (
    <td className="class-compare-col" onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={comparing.picks.includes(pick)}
        disabled={blocked}
        onChange={() => comparing.toggle(pick)}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={`Compare ${name}`}
        title={blocked ? `At most ${MAX_COMPARED} ${what} at once` : `Compare ${name}`}
      />
    </td>
  );
}

/** What a card's Compare button says. */
export const compareLabel = (comparing: Comparing, pick: string, name: string, what: string) =>
  comparing.blocked(pick) ? `At most ${MAX_COMPARED} ${what} at once: untick one in the table` : `Compare ${name} with other ${what}`;
