/**
 * Where plans disagree (planConflicts.ts): Plans to settle at the top of the Team plan, each with a button to the
 * plans that settle it and one to dismiss it, and the same line under the entry in the Planner.
 */
import "./plan-conflicts.css";
import { useMemo, useState } from "react";
import type { Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { useKept } from "../../keptChoices";
import { planConflicts, readDismissed, type PlanConflict, type PlanConflictKind } from "../../planConflicts";
import { characterKeyOfUnit } from "../../portraits";
import { Icon } from "../Icon";
import { useArchiveEntries } from "./entries";

/** The run's conflicts as its plans are now, with the dismissed ones told apart. */
export function usePlanConflicts(units: readonly Unit[], runId: string) {
  const { ref, entries } = useArchiveEntries();
  const [dismissed, setDismissed] = useKept<string[]>(`divine-pulse-plan-conflicts-dismissed-${runId}`, readDismissed);
  const all = useMemo(() => {
    const weapons = new Set(entries.filter((e) => e.kind === "weapon").map((e) => e.id));
    const names = new Map(ref?.characters.map((c) => [c.key, c.name]));
    return planConflicts(units, { charKey: characterKeyOfUnit, nameOf: (k) => names.get(k) ?? k, isWeapon: (n) => weapons.has(n) });
  }, [units, ref, entries]);
  return {
    open: all.filter((c) => !dismissed.includes(c.id)),
    hidden: all.filter((c) => dismissed.includes(c.id)),
    // Ids of plans that have changed since are dropped, so the list never grows.
    dismiss: (c: PlanConflict) => setDismissed([...all.map((x) => x.id).filter((id) => dismissed.includes(id)), c.id]),
    restore: () => setDismissed([]),
  };
}

export function PlansToSettle({ units, runId, onOpen }: { units: readonly Unit[]; runId: string; onOpen: (u: Unit) => void }) {
  const { open, hidden, dismiss, restore } = usePlanConflicts(units, runId);
  const [justDismissed, setJustDismissed] = useState(false);
  if (!open.length && !(hidden.length && justDismissed)) {
    return hidden.length ? <p className="plan-conflicts-hidden"><button type="button" className="link-btn" onClick={restore}>Show {hidden.length} dismissed</button></p> : null;
  }
  return (
    <section className="plan-conflicts" aria-label="Plans to settle">
      <h3>Plans to settle{open.length > 0 && ` (${open.length})`}</h3>
      {open.length > 0 && (
        <ul>
          {open.map((c) => (
            <li key={c.id}>
              <Icon name={CONCEPT_ICON[c.kind === "support" ? "supports" : c.kind === "battalion" ? "battalion" : "equipment"]} />
              <span className="plan-conflict-text">{c.text}</span>
              <span className="plan-conflict-actions">
                {c.units.map((u) => <button key={u.key} type="button" className="btn small" onClick={() => onOpen(u)} title={`Open ${u.name}'s plan`}>{u.name}</button>)}
                <button type="button" className="icon-btn" onClick={() => { setJustDismissed(true); dismiss(c); }} aria-label={`Dismiss: ${c.text}`} title="Dismiss until these plans change"><Icon name={CONCEPT_ICON.close} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {hidden.length > 0 && <button type="button" className="link-btn plan-conflicts-restore" onClick={restore}>Show {hidden.length} dismissed</button>}
    </section>
  );
}

/** One unit's conflicts of a kind, under that part of its plan. `units` carry the plan as it is being edited. */
export function PlanConflictLines({ units, runId, unit, kind }: { units: readonly Unit[]; runId: string; unit: Unit; kind: PlanConflictKind }) {
  const { open } = usePlanConflicts(units, runId);
  const mine = open.filter((c) => c.kind === kind && c.units.some((u) => u.key === unit.key));
  if (!mine.length) return null;
  return <ul className="plan-conflict-lines">{mine.map((c) => <li key={c.id}>{c.text}</li>)}</ul>;
}
