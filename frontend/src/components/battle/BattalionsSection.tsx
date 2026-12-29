/**
 * History's Battalions section: each battalion the run used, with who led it, its level, the endurance it has left,
 * (as the roster was last read) and a small chart of its endurance battle by battle (battalionHistory.ts). A battalion near its level cap, or low on
 * endurance before the next battle, says so. A bar opens that battle. Table, beside the title, lists each battle's
 * endurance instead of the charts (kept between visits); screen readers hear each chart as a sentence.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battalions-section.css";
import { useMemo } from "react";
import { readKeptOne, useKept } from "../../keptChoices";
import type { Battle, Unit } from "../../api";
import { useReference } from "../../reference/types";
import { battalionReference } from "../../reference/battalions";
import { plural } from "../../format";
import { Section } from "../layout";
import { BattalionLink, UnitLink } from "../Links";
import { battleName } from "./scenarios";
import { BATTALIONS_SECTION_ID, battalionHistory, enduranceSummary, lowEndurance, withEnduranceNow, type BattalionRun } from "./battalionHistory";

const CHART_H = 28;
const BAR_W = 9;
const GAP = 3;
const KEPT_TABLE = "divine-pulse-battalions-table";

const enduranceText = (endurance: number | null, full: number | undefined) =>
  endurance === null ? "not read" : full ? `${endurance} / ${full}` : String(endurance);

function EnduranceChart({ run, full, onOpen }: { run: BattalionRun; full: number | undefined; onOpen: (battleId: string) => void }) {
  const top = Math.max(full ?? 0, ...run.points.map((p) => p.endurance ?? 0), 1);
  const width = run.points.length * (BAR_W + GAP) - GAP;
  return (
    <svg className="battalion-chart" width={width} height={CHART_H} viewBox={`0 0 ${width} ${CHART_H}`} role="img" aria-label={`${run.name}. ${enduranceSummary(run, full)}`}>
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

/** The chart's numbers: each battle it was in, oldest first, as a button that opens the battle. */
function EnduranceList({ run, full, onOpen }: { run: BattalionRun; full: number | undefined; onOpen: (battleId: string) => void }) {
  return (
    <ol className="battalion-points" aria-label={`${run.name}'s endurance, battle by battle`}>
      {run.points.map((p) => (
        <li key={p.battle.id}>
          <button type="button" className="link-btn" onClick={() => onOpen(p.battle.id)}>{battleName(p.battle).title}</button>
          <span className="num">{enduranceText(p.endurance, full)}</span>
          <span className="muted small">
            {p.leader}
            {p.replenished ? " · replenished" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function BattalionsSection({ battles, roster, onOpen }: { battles: Battle[]; roster: Unit[]; onOpen: (battleId: string) => void }) {
  const runs = useMemo(() => withEnduranceNow(battalionHistory(battles), roster), [battles, roster]);
  const ref = useReference();
  const [asTable, setAsTable] = useKept<boolean>(KEPT_TABLE, (raw) => readKeptOne(raw, [true, false], false));
  if (!runs.length) return null;
  const fullOf = (run: BattalionRun) => battalionReference(ref?.battalions ?? [], run.name, run.id)?.endurance;
  const low = runs.filter((r) => lowEndurance(r, fullOf(r)));
  return (
    <div id={BATTALIONS_SECTION_ID}>
    <Section
      title="Battalions"
      icon={CONCEPT_ICON.battalion}
      right={
        <button type="button" className="battalions-table-switch" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}
          title={asTable ? "Show endurance over the run as charts" : "Show endurance over the run as numbers, battle by battle"}>
          Table
        </button>
      }
    >
      {low.length > 0 && (
        <p className="notice battalions-low" role="status">
          Low on endurance before the next battle: {low.map((r, i) => <span key={r.key}>{i > 0 && ", "}<BattalionLink name={r.name} /> ({r.endurance} of {fullOf(r)})</span>)}.
        </p>
      )}
      <div className="table-wrap">
        <table className="units battalions-table">
          <thead>
            <tr>
              <th className="left">Battalion</th>
              <th className="left">Led by</th>
              <th>Level</th>
              <th title="As last read: the roster's when a unit leads it now, or what its last battle left">Endurance</th>
              <th title="Endurance at the end of each battle it was in, oldest first">Over the run</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const full = fullOf(run);
              return (
                <tr key={run.key}>
                  <td className="left"><b><BattalionLink name={run.name} /></b><span className="muted small"> · {plural(run.points.length, "battle")}</span></td>
                  <td className="left">{run.leaders.map((name, i) => <span key={run.leaderKeys[i]}>{i > 0 && ", "}<UnitLink unitKey={run.leaderKeys[i]} name={name} /></span>)}</td>
                  <td className="num" title={run.levelExp !== null && run.level !== null && run.level < 5 ? `${run.levelExp} of 100 EXP to level ${run.level + 1}` : undefined}>
                    {run.level ?? "—"}
                    {run.cap === "max" && <span className="battalion-cap"> max</span>}
                    {run.cap === "close" && <span className="battalion-cap"> near max</span>}
                  </td>
                  <td className={`num${lowEndurance(run, full) ? " battalion-low" : ""}`}>{run.endurance === null ? "—" : enduranceText(run.endurance, full)}</td>
                  <td className={asTable ? "left" : undefined}>
                    {asTable ? <EnduranceList run={run} full={full} onOpen={onOpen} /> : <EnduranceChart run={run} full={full} onOpen={onOpen} />}
                  </td>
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
