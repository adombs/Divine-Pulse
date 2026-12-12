/**
 * History's Battalions section: each battalion the run used, with who led it, its level, the endurance it has left,
 * and a small chart of its endurance battle by battle (battalionHistory.ts). A battalion near its level cap, or low on
 * endurance before the next battle, says so. A bar opens that battle.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battalions-section.css";
import { useMemo } from "react";
import type { Battle } from "../../api";
import { useReference } from "../../reference/types";
import { battalionReference } from "../../reference/battalions";
import { plural } from "../../format";
import { Section } from "../layout";
import { battleName } from "./scenarios";
import { BATTALIONS_SECTION_ID, battalionHistory, lowEndurance, type BattalionRun } from "./battalionHistory";

const CHART_H = 28;
const BAR_W = 9;
const GAP = 3;

function EnduranceChart({ run, full, onOpen }: { run: BattalionRun; full: number | undefined; onOpen: (battleId: string) => void }) {
  const top = Math.max(full ?? 0, ...run.points.map((p) => p.endurance ?? 0), 1);
  const width = run.points.length * (BAR_W + GAP) - GAP;
  return (
    <svg className="battalion-chart" width={width} height={CHART_H} viewBox={`0 0 ${width} ${CHART_H}`} role="img" aria-label={`${run.name}'s endurance over ${plural(run.points.length, "battle")}`}>
      {run.points.map((p, i) => {
        const h = p.endurance === null ? 2 : Math.max(2, (CHART_H * p.endurance) / top);
        const label = `${battleName(p.battle).title}: ${p.endurance === null ? "endurance not read" : `${p.endurance}${full ? ` of ${full}` : ""} endurance`}, led by ${p.leader}${p.replenished ? " (replenished before it)" : ""}`;
        return (
          <rect key={p.battle.id} x={i * (BAR_W + GAP)} y={CHART_H - h} width={BAR_W} height={h} rx={1.5}
            className={`${p.endurance === null ? "unknown" : ""}${p.replenished ? " replenished" : ""}`} onClick={() => onOpen(p.battle.id)}>
            <title>{label}</title>
          </rect>
        );
      })}
    </svg>
  );
}

export function BattalionsSection({ battles, onOpen }: { battles: Battle[]; onOpen: (battleId: string) => void }) {
  const runs = useMemo(() => battalionHistory(battles), [battles]);
  const ref = useReference();
  if (!runs.length) return null;
  const fullOf = (run: BattalionRun) => battalionReference(ref?.battalions ?? [], run.name, run.id)?.endurance;
  const low = runs.filter((r) => lowEndurance(r, fullOf(r)));
  return (
    <div id={BATTALIONS_SECTION_ID}>
    <Section title="Battalions" icon={CONCEPT_ICON.battalion}>
      {low.length > 0 && (
        <p className="notice battalions-low" role="status">
          Low on endurance before the next battle: {low.map((r) => `${r.name} (${r.endurance} of ${fullOf(r)})`).join(", ")}.
        </p>
      )}
      <div className="table-wrap">
        <table className="units battalions-table">
          <thead>
            <tr>
              <th className="left">Battalion</th>
              <th className="left">Led by</th>
              <th>Level</th>
              <th>Endurance</th>
              <th title="Endurance at the end of each battle it was in, oldest first">Over the run</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const full = fullOf(run);
              return (
                <tr key={run.key}>
                  <td className="left"><b>{run.name}</b><span className="muted small"> · {plural(run.points.length, "battle")}</span></td>
                  <td className="left">{run.leaders.join(", ")}</td>
                  <td className="num" title={run.levelExp !== null && run.level !== null && run.level < 5 ? `${run.levelExp} of 100 EXP to level ${run.level + 1}` : undefined}>
                    {run.level ?? "—"}
                    {run.cap === "max" && <span className="battalion-cap"> max</span>}
                    {run.cap === "close" && <span className="battalion-cap"> near max</span>}
                  </td>
                  <td className={`num${lowEndurance(run, full) ? " battalion-low" : ""}`}>{run.endurance === null ? "—" : full ? `${run.endurance} / ${full}` : run.endurance}</td>
                  <td><EnduranceChart run={run} full={full} onOpen={onOpen} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
    </div>
  );
}
