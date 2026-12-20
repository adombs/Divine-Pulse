/** How far a run has got through its story, as words and a thin line: on Home's run cards and the Runs list. */
import "./run-progress.css";
import type { RunSummary } from "../api";
import { progressText, runProgress } from "./battle/scenarios";

export function RunProgressLine({ run }: { run: Pick<RunSummary, "last_chapter" | "route"> }) {
  const p = runProgress(run.last_chapter, run.route);
  if (!p) return null;
  const text = progressText(p);
  const share = Math.min(1, p.chapter / p.of);
  return (
    <span className={`run-progress${p.done ? " done" : ""}`} title={p.routeKnown ? undefined : `Counted out of ${p.of}, the longest route, until the run's route is known`}>
      <span className="run-progress-text">{text}</span>
      <span className="run-progress-bar" role="meter" aria-label="Story progress" aria-valuemin={0} aria-valuemax={p.of} aria-valuenow={p.chapter} aria-valuetext={text}>
        <span style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  );
}
