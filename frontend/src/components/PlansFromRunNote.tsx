/**
 * Roster: a one-time offer to bring plans over from another run, once a new run's units arrive and none has a plan
 * yet. "Use plans" opens Import plans on "From a run" with the newest run that has plans. Opening it or dismissing the
 * note keeps it gone for this run (planTransfer.ts `offersPlansFromRun`).
 */
import { useEffect, useState } from "react";
import { api, type RunSummary, type Unit } from "../api";
import { isCompanion } from "../companion";
import { CONCEPT_ICON } from "../icons/concepts";
import { useKept } from "../keptChoices";
import { offersPlansFromRun, planIsEmpty, planSourceOrder } from "../planTransfer";
import { Icon } from "./Icon";
import { PlansTransfer } from "./PlansTransfer";
import type { ToastState } from "./Toasts";
import "./required-assets.css";

/** The newest other run with a plan on a unit or kept for a character, or null. */
async function newestRunWithPlans(runs: RunSummary[], runId: string): Promise<RunSummary | null> {
  for (const run of planSourceOrder(runs, runId)) {
    const [units, kept] = await Promise.all([api.units(run.id), api.plans(run.id).then((r) => r.plans)]);
    if (units.some((u) => !planIsEmpty(u.plan)) || Object.values(kept).some((p) => !planIsEmpty(p))) return run;
  }
  return null;
}

export function PlansFromRunNote({ run, units, toasts }: { run: RunSummary; units: Unit[]; toasts: ToastState }) {
  const [dismissed, setDismissed] = useKept(`roster.plansOffer.${run.id}`, (raw) => raw === "true");
  const [offer, setOffer] = useState<{ from: RunSummary; runs: RunSummary[] } | null>(null);
  const [open, setOpen] = useState(false);
  const eligible = !isCompanion() && offersPlansFromRun(units, dismissed);

  // A new run starts from nothing; the offer itself outlives the note, so "Use plans" can still open the import.
  useEffect(() => { setOffer(null); setOpen(false); }, [run.id]);

  useEffect(() => {
    if (!eligible) return;
    let live = true;
    api.runs().then(async ({ runs }) => {
      const from = await newestRunWithPlans(runs, run.id);
      if (live && from) setOffer({ from, runs });
    }).catch(() => {}); // An offer, not a feature: say nothing if it can't be worked out.
    return () => { live = false; };
  }, [eligible, run.id]);

  return <>
    {eligible && offer && (
      <div className="game-files-alert plans-offer" role="status">
        <p className="game-files-alert-text"><Icon name={CONCEPT_ICON.info} className="update-banner-icon" /><strong>Use plans from “{offer.from.name}”?</strong> Pick the characters to bring over.</p>
        <button type="button" className="btn" onClick={() => { setOpen(true); setDismissed(true); }}>Use plans</button>
        <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(true)}><Icon name={CONCEPT_ICON.close} /></button>
      </div>
    )}
    {open && offer && <PlansTransfer mode="import" runs={offer.runs} runId={run.id} fromRunId={offer.from.id} toasts={toasts} onClose={() => setOpen(false)} />}
  </>;
}
