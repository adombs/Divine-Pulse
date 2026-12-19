/**
 * Roster → Team plan: one table of every unit that has a plan, with the next class each is planned for, whether it
 * can take it now, and what's missing. The checks are the Planner's own (planProgress.ts). A row opens that unit in
 * the Planner.
 */
import "./team-plan.css";
import { useMemo, useState } from "react";
import { readKeptOne, useKept } from "../../keptChoices";
import type { Unit } from "../../api";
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

function Needs({ row }: { row: TeamPlanRow }) {
  if (!row.nextClass) return <span className="muted">No class left to take</span>;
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
      {!!row.cls.level && <span className="team-plan-exam" title={row.cls.seal ?? undefined}>Lv {row.cls.level}{row.cls.seal ? ` · ${row.cls.seal}` : ""}</span>}
    </span>
  );
}

export function TeamPlanButton({ units, runId, part2, toasts }: { units: Unit[]; runId: string; part2: boolean; toasts: ToastState }) {
  const [shown, setOpen] = useRosterWindow("team-plan");
  const [order, setOrder] = useKept<Order>("divine-pulse-team-plan-order", (raw) => readKeptOne<Order>(raw, ["closest", "roster"], "closest"));
  const [opened, setOpened] = useState<Unit | null>(null);
  const ref = useReference();
  const rows = useMemo(() => {
    const planned = units.filter((u) => u.on_roster !== false && !planIsEmpty(u.plan));
    const all = planned.map((u) => teamPlanRow(u, u.plan!, characterKeyOfUnit(u), ref?.characters.find((c) => c.key === characterKeyOfUnit(u)), ref?.classes ?? [], tidyAbility));
    return order === "closest" ? closestToDone(all) : all;
  }, [units, ref, order]);
  const anyPlan = units.some((u) => !planIsEmpty(u.plan));
  const open = shown && anyPlan;
  return (
    <>
      <button type="button" className="btn small team-plan-open" onClick={() => setOpen(true)} disabled={!anyPlan} title={anyPlan ? "What every unit's plan still needs" : "No unit has a plan yet"}>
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
                      : r.needs.ready ? <span className="team-plan-yes"><Icon name={CONCEPT_ICON.done} /> Yes</span> : <span>Not yet</span>}
                  </td>
                  <td className="left"><Needs row={r} /></td>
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
