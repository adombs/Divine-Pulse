/**
 * Roster → Team plan: one table of every living unit that has a plan, with the next class each is planned for, whether it
 * can take it now (skill ranks and, from the run's last recorded battle, level), and what's missing. The checks are the Planner's own (planProgress.ts). A row opens that unit in
 * the Planner.
 */
import "./team-plan.css";
import { useMemo, useState } from "react";
import { lastLevels } from "../../classTakers";
import { useRunBattles } from "../../runBattles";
import { readKeptOne, useKept } from "../../keptChoices";
import type { Unit } from "../../api";
import { livingUnits } from "../../roster";
import { useRosterWindow } from "../../useRosterWindow";
import { tidyAbility } from "../../appearance";
import { CONCEPT_ICON } from "../../icons/concepts";
import { characterKeyOfUnit } from "../../portraits";
import { closestToDone, teamPlanRow, type TeamPlanRow } from "../../planProgress";
import { planIsEmpty } from "../../planTransfer";
import { SKILL_LABEL, useReference } from "../../reference/types";
import { Icon } from "../Icon";
import { ClassLink } from "../Links";
import { Modal } from "../Modal";
import { RankIcon } from "../RankIcon";
import { SkillIcon } from "../SkillIcon";
import type { ToastState } from "../Toasts";
import { Portrait, Segmented } from "../ui";
import { PlannerWindow } from "./Planner";

type Order = "closest" | "roster";

/** The count of a plan's things reached, as "2/3"; a dash when the plan has none. */
const Count = ({ reached, total }: { reached: number; total: number }) =>
  total === 0 ? <span className="muted">-</span> : <span className={`team-plan-count${reached === total ? " done" : ""}`}>{reached}/{total}</span>;

/** The unit's level from the run's last recorded battle; undefined when no battle says. */
type LevelOf = (u: Unit) => number | undefined;

/** Whether the exam's level is reached: true when no level is needed or none is known (the ranks then decide). */
const levelReached = (row: TeamPlanRow, levelOf: LevelOf) => {
  const level = levelOf(row.unit);
  return !row.cls?.level || level === undefined || level >= row.cls.level;
};

/** The planned battalion's Authority, while the unit's rank doesn't reach it. */
function BattalionNeed({ row }: { row: TeamPlanRow }) {
  const b = row.battalion;
  if (!b || b.met) return null;
  return (
    <span className="plan-req" title={`${b.battalion} needs Authority ${b.needed} (now ${b.now || "unranked"})`}>
      <SkillIcon skill="authority" /><RankIcon rank={b.needed} />
    </span>
  );
}

function Needs({ row, levelOf }: { row: TeamPlanRow; levelOf: LevelOf }) {
  const battalion = <BattalionNeed row={row} />;
  if (!row.nextClass) return row.battalion && !row.battalion.met ? <span className="team-plan-needs">{battalion}</span> : <span className="muted">No class left to take</span>;
  if (!row.cls) return <span className="muted">Class details need the game files</span>;
  if (!row.possible) return <span className="team-plan-no">This unit can't take it</span>;
  const { missing } = row.needs;
  return (
    <span className="team-plan-needs">
      {missing.map((r) => (
        <span key={r.skill} className="plan-req" title={`${SKILL_LABEL[r.skill]} ${r.rank} (now ${row.unit.skills?.[r.skill]?.rank ?? "unranked"})`}>
          <SkillIcon skill={r.skill} /><RankIcon rank={r.rank} />
        </span>
      ))}
      {row.cls.requirement_any && missing.length > 0 && <span className="muted">any one</span>}
      {!!row.cls.level && (() => {
        const level = levelOf(row.unit);
        const reached = level !== undefined && level >= row.cls.level;
        const what = [reached ? null : `Lv ${row.cls.level}${level !== undefined ? ` (now ${level})` : ""}`, row.cls.seal].filter(Boolean).join(" · ");
        return what ? <span className="team-plan-exam" title={row.cls.seal ?? undefined}>{what}</span> : null;
      })()}
      {battalion}
    </span>
  );
}

export function TeamPlanButton({ units, runId, part2, toasts, battleVersion }: { units: Unit[]; runId: string; part2: boolean; toasts: ToastState; battleVersion: number }) {
  const [shown, setOpen] = useRosterWindow("team-plan");
  const [order, setOrder] = useKept<Order>("divine-pulse-team-plan-order", (raw) => readKeptOne<Order>(raw, ["closest", "roster"], "closest"));
  const [opened, setOpened] = useState<Unit | null>(null);
  const ref = useReference();
  // The Roster's own read of the run's battles: levels as Before battle has them.
  const read = useRunBattles(runId, battleVersion);
  const levels = useMemo(() => (read.state === "ready" ? lastLevels(read.battles) : null), [read]);
  const levelOf: LevelOf = useMemo(() => (u: Unit) => levels?.get(u.key), [levels]);
  const rows = useMemo(() => {
    const planned = livingUnits(units).filter((u) => !planIsEmpty(u.plan));
    const all = planned.map((u) => teamPlanRow(u, u.plan!, characterKeyOfUnit(u), ref?.characters.find((c) => c.key === characterKeyOfUnit(u)), ref?.classes ?? [], tidyAbility, ref?.battalions));
    if (order !== "closest") return all;
    // Closest to done, with those who can take their exam now (ranks and level) first.
    const now = (r: TeamPlanRow) => (r.possible && r.needs.ready && levelReached(r, levelOf) ? 0 : 1);
    return closestToDone(all).map((r, i) => [r, i] as const).sort((a, b) => now(a[0]) - now(b[0]) || a[1] - b[1]).map(([r]) => r);
  }, [units, ref, order, levelOf]);
  const anyPlan = livingUnits(units).some((u) => !planIsEmpty(u.plan));
  const open = shown && anyPlan;
  return (
    <>
      <button type="button" className="btn small team-plan-open" onClick={() => setOpen(true)} disabled={!anyPlan} title={anyPlan ? "What every unit's plan still needs" : "No living unit has a plan yet"}>
        <Icon name={CONCEPT_ICON.plan} /> Team plan
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Team plan"
        icon={<Icon name={CONCEPT_ICON.plan} />}
        wide
        className="team-plan"
        actions={<Segmented label="Order" value={order} onChange={setOrder} options={[["closest", "Closest to done", "Fewest steps left first"], ["roster", "Roster order"]]} />}
      >
        <div className="table-wrap">
          <table className="team-plan-table">
            <thead>
              <tr>
                <th className="left">Unit</th>
                <th className="left">Next class</th>
                <th className="left">Can take it now</th>
                <th className="left">Still needs</th>
                <th title="Skill ranks planned and reached">Skills</th>
                <th title="Combat arts planned and learned">Arts</th>
                <th title="Abilities planned and learned">Abilities</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.unit.key} tabIndex={0} onClick={() => setOpened(r.unit)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpened(r.unit))}>
                  <td className="left"><span className="who"><Portrait unit={r.unit} part2={part2} size={30} /><span className="who-label">{r.unit.name}</span></span></td>
                  <td className="left">{r.nextClass ? <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><ClassLink name={r.nextClass} /></span> : <span className="muted">-</span>}</td>
                  <td className="left">
                    {!r.nextClass || !r.cls ? <span className="muted">-</span> : !r.possible ? <span className="team-plan-no">No</span>
                      : r.needs.ready && levelReached(r, levelOf) ? <span className="team-plan-yes"><Icon name={CONCEPT_ICON.done} /> Yes</span> : <span>Not yet</span>}
                  </td>
                  <td className="left"><Needs row={r} levelOf={levelOf} /></td>
                  <td><Count {...r.skills} /></td>
                  <td><Count {...r.arts} /></td>
                  <td><Count {...r.abilities} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>
      <PlannerWindow open={!!opened} onClose={() => setOpened(null)} start={opened ?? units[0]} units={units} runId={runId} toasts={toasts} />
    </>
  );
}
