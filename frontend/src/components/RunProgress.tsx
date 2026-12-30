/** How far a run has got through its story, as words and a thin line: on Home's run cards and the Runs list. */
import "./run-progress.css";
import type { RunSummary } from "../api";
import { progressText, runProgress } from "./battle/scenarios";

/** `short` goes beside the chapter's own name (Home): "4 of 22", and nothing while the route, so its length, isn't known. */
export function RunProgressLine({ run, short }: { run: Pick<RunSummary, "last_chapter" | "route">; short?: boolean }) {
  const p = runProgress(run.last_chapter, run.route);
  if (!p || (short && !p.routeKnown)) return null;
  const text = progressText(p);
  // Without a route the story's length isn't known, so there is no share to draw.
  if (!p.routeKnown) return <span className="run-progress" title="The route isn't chosen yet">{text}</span>;
  return (
    <span className={`run-progress${p.done ? " done" : ""}`} title={short ? text : undefined}>
      <span className="run-progress-text">{short && !p.done ? `${p.chapter} of ${p.of}` : text}</span>
      <span className="run-progress-bar" role="meter" aria-label="Story progress" aria-valuemin={0} aria-valuemax={p.of} aria-valuenow={p.chapter} aria-valuetext={text}>
        <span style={{ width: `${Math.min(1, p.chapter / p.of) * 100}%` }} />
      </span>
    </span>
  );
}
