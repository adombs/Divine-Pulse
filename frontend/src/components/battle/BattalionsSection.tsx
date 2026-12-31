/**
 * History's Battalions tab: each battalion the run used, with who led it, its level, the endurance it has left (the ones
 * low on it first), and a small chart of its endurance battle by battle (battalionHistory.ts); a bar opens that battle.
 * By Battle lists the same endurance as numbers, a row per battle (the choice is kept between visits); screen readers
 * hear each chart as a sentence.
 */
import "./battalions-section.css";
import { useMemo } from "react";
import { readKeptOne, useKept } from "../../keptChoices";
import type { Battle, Unit } from "../../api";
import { useReference } from "../../reference/types";
import { battalionReference } from "../../reference/battalions";
import { EmptyState } from "../layout";
import { BattalionLink, UnitLink } from "../Links";
import { Segmented } from "../ui";
import { battleName } from "./scenarios";
import { battalionHistory, enduranceSummary, lowEndurance, withEnduranceNow, type BattalionRun } from "./battalionHistory";

const CHART_H = 28;
const BAR_W = 9;
const GAP = 3;
const KEPT_TABLE = "divine-pulse-battalions-table";

const enduranceText = (endurance: number | null, full: number | undefined) =>
  endurance === null ? "—" : full ? `${endurance} / ${full}` : String(endurance);

function EnduranceChart({ run, full, onOpen }: { run: BattalionRun; full: number | undefined; onOpen: (battleId: string) => void }) {
  const top = Math.max(full ?? 0, ...run.points.map((p) => p.endurance ?? 0), 1);
  const width = run.points.length * (BAR_W + GAP) - GAP;
  return (
    <svg className="battalion-chart" width={width} height={CHART_H} viewBox={`0 0 ${width} ${CHART_H}`} role="img" aria-label={`${run.name}. ${enduranceSummary(run, full)}`}>
      {run.points.map((p, i) => {
        const h = p.endurance === null ? 0 : Math.max(2, (CHART_H * p.endurance) / top);
        const label = `${battleName(p.battle).title}: ${p.endurance === null ? "endurance not read" : `${p.endurance}${full ? ` of ${full}` : ""} endurance`}, led by ${p.leader}${p.replenished ? " (replenished before it)" : ""}`;
        return (
          <g key={p.battle.id} onClick={() => onOpen(p.battle.id)}>
            <title>{label}</title>
            <rect className="all" x={i * (BAR_W + GAP)} width={BAR_W} height={CHART_H} rx={1.5} />
            {h > 0 && <rect className={lowEndurance(p, full) ? "low" : undefined} x={i * (BAR_W + GAP)} y={CHART_H - h} width={BAR_W} height={h} rx={1.5} />}
          </g>
        );
      })}
    </svg>
  );
}

/** The charts' numbers: a row for each battle a battalion was in, oldest first, a column for each battalion. */
function ByBattle({ runs, fullOf, onOpen }: { runs: BattalionRun[]; fullOf: (run: BattalionRun) => number | undefined; onOpen: (battleId: string) => void }) {
  const battles = new Map<string, Battle>();
  for (const run of runs) for (const p of run.points) battles.set(p.battle.id, p.battle);
  const rows = [...battles.values()].sort((a, b) => a.started_at.localeCompare(b.started_at));
  return (
    <div className="table-wrap">
      <table className="units battalions-table">
        <thead>
          <tr>
            <th className="left">Battle</th>
            {runs.map((run) => <th key={run.key} className="battalion-col"><BattalionLink name={run.name} /></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td className="left">
                <button type="button" className="link-btn" title="Open this battle" onClick={() => onOpen(b.id)}>{battleName(b).title}</button>
                <span className="battalion-date">{new Date(b.started_at).toLocaleDateString()}</span>
              </td>
              {runs.map((run) => {
                const p = run.points.find((x) => x.battle.id === b.id);
                return (
                  <td key={run.key} className={`num${p && lowEndurance(p, fullOf(run)) ? " battalion-low" : ""}`} title={p ? `Led by ${p.leader}` : undefined}>
                    {p ? enduranceText(p.endurance, fullOf(run)) : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BattalionsSection({ battles, roster, onOpen }: { battles: Battle[]; roster: readonly Unit[]; onOpen: (battleId: string) => void }) {
  const history = useMemo(() => withEnduranceNow(battalionHistory(battles), roster), [battles, roster]);
  const ref = useReference();
  const [asTable, setAsTable] = useKept<boolean>(KEPT_TABLE, (raw) => readKeptOne(raw, [true, false], false));
  if (!history.length) return <EmptyState title="No battalions yet">A battalion shows here once a unit has led it in a recorded battle.</EmptyState>;
  const fullOf = (run: BattalionRun) => battalionReference(ref?.battalions ?? [], run.name, run.id)?.endurance;
  const isLow = (run: BattalionRun) => lowEndurance(run, fullOf(run));
  const runs = [...history.filter(isLow), ...history.filter((r) => !isLow(r))];
  return (
    <>
      <div className="toolbar">
        <Segmented label="Show endurance" value={asTable ? "battles" : "battalions"} onChange={(v) => setAsTable(v === "battles")}
          options={[["battalions", "By Battalion"], ["battles", "By Battle"]] as const} />
      </div>
      {asTable ? <ByBattle runs={runs} fullOf={fullOf} onOpen={onOpen} /> : (
        <div className="table-wrap">
          <table className="units battalions-table">
            <thead>
              <tr>
                <th className="left">Battalion</th>
                <th className="left">Led by</th>
                <th>Battles</th>
                <th>Level</th>
                <th title="As last read: the roster's when a unit leads it now, or what its last battle left">Endurance</th>
                <th className="left battalion-over" title="Endurance at the end of each battle it was in, oldest first">Over the run</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const full = fullOf(run);
                return (
                  <tr key={run.key}>
                    <td className="left battalion-name"><BattalionLink name={run.name} /></td>
                    <td className="left">{run.leaders.map((name, i) => <span key={run.leaderKeys[i]}>{i > 0 && ", "}<UnitLink unitKey={run.leaderKeys[i]} name={name} /></span>)}</td>
                    <td className="num">{run.points.length}</td>
                    <td className="num" title={run.levelExp !== null && run.level !== null && run.level < 5 ? `${run.levelExp} of 100 EXP to level ${run.level + 1}` : undefined}>
                      {run.cap && <span className="battalion-cap">{run.cap === "max" ? "max" : "near max"}</span>}
                      {run.level ?? "—"}
                    </td>
                    <td className={`num${isLow(run) ? " battalion-low" : ""}`}>
                      {isLow(run) && <span className="battalion-tag">Low</span>}
                      {enduranceText(run.endurance, full)}
                    </td>
                    <td className="left battalion-over"><EnduranceChart run={run} full={full} onOpen={onOpen} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
