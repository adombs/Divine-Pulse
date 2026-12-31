/**
 * Roster → Team plan: one table of every living unit that has a plan, with the next class each is planned for, whether it
 * can take it now (skill ranks and, from the run's last recorded battle, level), and what's missing. The checks are the
 * Planner's own (planProgress.ts). A row opens that unit in the Planner. Its other view is Endings (Endings.tsx).
 */
import "./team-plan.css";
import { Fragment, useMemo, useState } from "react";
import { lastLevels } from "../../classTakers";
import { useRunBattles } from "../../runBattles";
import { readKeptOne, useKept } from "../../keptChoices";
import type { RunRoute, Unit } from "../../api";
import { livingUnits } from "../../roster";
import { useRosterWindow } from "../../useRosterWindow";
import { tidyAbility } from "../../appearance";
import { CONCEPT_ICON } from "../../icons/concepts";
import { characterKeyOfUnit } from "../../portraits";
import { closestToDone, examNow, teamPlanRow, type TeamPlanRow } from "../../planProgress";
import { planIsEmpty } from "../../planTransfer";
import { SKILL_LABEL, useReference } from "../../reference/types";
import { Icon } from "../Icon";
import { ClassLink } from "../Links";
import { Modal } from "../Modal";
import { RankIcon } from "../RankIcon";
import { SkillIcon } from "../SkillIcon";
import type { ToastState } from "../Toasts";
import { Segmented } from "../ui";
import { BattlesReadError } from "../BattlesReadError";
import { UnitCell, WindowTable } from "../rosterWindowParts";
import { Endings } from "./Endings";
import { PlannerWindow } from "./Planner";
import { PlansToSettle } from "./PlanConflicts";

type Order = "closest" | "roster";
type View = "units" | "endings";

/** The count of a plan's things reached, as "2/3"; a dash when the plan has none. */
const Count = ({ reached, total }: { reached: number; total: number }) =>
  total === 0 ? <span className="quiet">—</span> : <span className={reached === total ? "good" : undefined}>{reached}/{total}</span>;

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

/** What stands between the unit and its next class (ranks, level), and its battalion's Authority. */
function Needs({ row, level }: { row: TeamPlanRow; level: number | undefined }) {
  const { cls, needs, unit } = row;
  if (cls && !row.possible) return <span className="team-plan-needs"><span className="quiet">Can't take this class</span><BattalionNeed row={row} /></span>;
  const short = cls?.level && level !== undefined && level < cls.level;
  if (!needs.missing.length && !short && (!row.battalion || row.battalion.met)) return <span className="quiet">—</span>;
  return (
    <span className="team-plan-needs">
      {needs.missing.map((r, i) => (
        <Fragment key={r.skill}>
          {cls?.requirement_any && i > 0 && <span className="quiet">or</span>}
          <span className="plan-req" title={`${SKILL_LABEL[r.skill]} ${r.rank} (now ${unit.skills?.[r.skill]?.rank ?? "unranked"})`}>
            <SkillIcon skill={r.skill} /><RankIcon rank={r.rank} />
          </span>
        </Fragment>
      ))}
      {short && <span>Level {cls.level} <span className="quiet">(now {level})</span></span>}
      <BattalionNeed row={row} />
    </span>
  );
}

export function TeamPlanButton({ units, everyone, runId, route, part2, toasts, battleVersion }: { units: Unit[]; /** Those who left too: a plan can still count on them. */ everyone: Unit[]; runId: string; route: RunRoute | null; part2: boolean; toasts: ToastState; battleVersion: number }) {
  const [shown, setOpen] = useRosterWindow("team-plan");
  const [order, setOrder] = useKept<Order>("divine-pulse-team-plan-order", (raw) => readKeptOne<Order>(raw, ["closest", "roster"], "closest"));
  const [view, setView] = useKept<View>("divine-pulse-team-plan-view", (raw) => readKeptOne<View>(raw, ["units", "endings"], "units"));
  const [opened, setOpened] = useState<Unit | null>(null);
  const ref = useReference();
  // The Roster's own read of the run's battles: levels as Before battle has them.
  const read = useRunBattles(runId, battleVersion);
  const levels = useMemo(() => (read.state === "ready" ? lastLevels(read.battles) : null), [read]);
  const rows = useMemo(() => {
    const planned = livingUnits(units).filter((u) => !planIsEmpty(u.plan));
    const all = planned.map((u) => teamPlanRow(u, u.plan!, characterKeyOfUnit(u), ref?.characters.find((c) => c.key === characterKeyOfUnit(u)), ref?.classes ?? [], tidyAbility, ref?.battalions));
    if (order !== "closest") return all;
    // Closest to done, with those who can take their exam now (ranks and level) first.
    const now = (r: TeamPlanRow) => (examNow(r, levels?.get(r.unit.key)) === "yes" ? 0 : 1);
    return closestToDone(all).map((r, i) => [r, i] as const).sort((a, b) => now(a[0]) - now(b[0]) || a[1] - b[1]).map(([r]) => r);
  }, [units, ref, order, levels]);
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
        wide
        className="team-plan"
        actions={<>
          {view === "units" && <Segmented label="Order" value={order} onChange={setOrder} options={[["closest", "Closest to done", "Fewest steps left first"], ["roster", "Roster order"]]} />}
          <Segmented label="View" value={view} onChange={setView} options={[["units", "Units"], ["endings", "Endings", "Who ends the run with whom"]]} />
        </>}
      >
        {view === "endings" ? <Endings units={everyone} runId={runId} route={route} part2={part2} toasts={toasts} onOpen={setOpened} /> : <>
        {read.state === "error" && <BattlesReadError onRetry={read.retry} />}
        <PlansToSettle units={everyone} runId={runId} onOpen={setOpened} />
        <WindowTable className="team-plan-table" label="Team plan">
          <thead>
            <tr>
              <th className="left" scope="col">Unit</th>
              <th className="left" scope="col">Next class</th>
              <th className="left" scope="col">Can take it</th>
              <th className="left" scope="col">Still needs</th>
              <th scope="col" title="Skill ranks reached">Skills</th>
              <th scope="col" title="Combat arts learned">Arts</th>
              <th scope="col" title="Abilities learned">Abilities</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const level = levels?.get(r.unit.key);
              const now = examNow(r, level);
              return (
                <tr key={r.unit.key} className="opens" tabIndex={0} title={`Open ${r.unit.name}'s plan`} onClick={() => setOpened(r.unit)} onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpened(r.unit))}>
                  <td className="left"><UnitCell unit={r.unit} part2={part2} sub={r.unit.class_name} link={false} /></td>
                  <td className="left">
                    {r.nextClass ? (
                      <span className="who-text">
                        <span className="who-name"><ClassLink name={r.nextClass} /></span>
                        {r.cls?.seal && <span className="who-class">{r.cls.seal}</span>}
                      </span>
                    ) : <span className="quiet">—</span>}
                  </td>
                  <td className="left">
                    {now === "yes" ? <span className="team-plan-yes good"><Icon name={CONCEPT_ICON.done} /> Yes</span>
                      : !r.cls ? <span className="quiet">—</span>
                      : now === "unknown" ? <span className="quiet" title={read.state === "ready" ? `Needs level ${r.cls.level}; no recorded battle has ${r.unit.name}'s level yet` : undefined}>—</span>
                      : <span className="quiet">{r.possible ? "Not yet" : "No"}</span>}
                  </td>
                  <td className="left"><Needs row={r} level={level} /></td>
                  <td className="num"><Count {...r.skills} /></td>
                  <td className="num"><Count {...r.arts} /></td>
                  <td className="num"><Count {...r.abilities} /></td>
                </tr>
              );
            })}
          </tbody>
        </WindowTable>
        </>}
      </Modal>
      <PlannerWindow open={!!opened} onClose={() => setOpened(null)} start={opened ?? units[0]} units={units} runId={runId} toasts={toasts} />
    </>
  );
}
