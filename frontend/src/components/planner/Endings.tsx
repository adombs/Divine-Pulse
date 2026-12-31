/**
 * The Team plan's Endings (planEndings.ts, #650): the pairs the plans take to a paired ending, those one step short,
 * and who has none, with a button that plans the pair for both of them.
 */
import "./plan-endings.css";
import { useMemo, useState } from "react";
import type { PlanSupportRank, RunRoute, Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { planEndings, withSupport, type EndingPair, type EndingRank, type EndingSide, type ShortPair } from "../../planEndings";
import { nameOfKey } from "../../planTransfer";
import { characterKeyOfUnit } from "../../portraits";
import { routesLeft } from "../../recruitment";
import { useSupports } from "../../reference/supports";
import { useReference } from "../../reference/types";
import { useSpoiler } from "../../spoilers";
import { runBylethGender, SpoilerSwitch } from "../reference/supports/shared";
import { GroupRow, UnitCell, WindowEmpty, WindowTable } from "../rosterWindowParts";
import type { ToastState } from "../Toasts";
import { Icon } from "../Icon";
import { planOf, savePlan } from "./Planner";

const COLUMNS = 4;

function Side({ side, part2 }: { side: EndingSide; part2: boolean }) {
  if (side.unit) return <UnitCell unit={side.unit} part2={part2} sub={side.unit.class_name} link={false} />;
  return <span className="who-text"><span className="who-name">{side.name}</span><span className="who-class">Not in the army yet</span></span>;
}

const Rank = ({ rank }: { rank: PlanSupportRank }) => <span className={`ending-rank${rank === "S" ? " s" : ""}`}>{rank}</span>;

export function Endings({ units, runId, route, part2, toasts, onOpen }: { /** Everyone in the run's file, in roster order. */ units: Unit[]; runId: string; route: RunRoute | null; part2: boolean; toasts: ToastState; /** Opens a unit's plan. */ onOpen: (u: Unit) => void }) {
  const [shown] = useSpoiler("supports");
  const supports = useSupports();
  const reference = useReference();
  const [saving, setSaving] = useState(false);
  const endings = useMemo(() => {
    if (!supports) return null;
    const names = new Map(reference?.characters.map((c) => [c.key, c.name]));
    return planEndings(units, { charKey: characterKeyOfUnit, nameOf: (k) => names.get(k) ?? nameOfKey(k), pairs: supports.pairs, byleth: runBylethGender(units), routes: routesLeft(route) });
  }, [units, supports, reference, route]);

  // Both plans get the pair, so the two sides agree. Undo puts both back as they were.
  const plan = async (a: EndingSide, b: EndingSide, rank: EndingRank) => {
    const sides = [[a, b], [b, a]].flatMap(([me, other]) => (me.unit ? [{ unit: me.unit, was: planOf(runId, me.unit), next: withSupport(planOf(runId, me.unit, true), other.key, rank) }] : []));
    const send = async (which: "was" | "next") => { for (const s of sides) await savePlan(runId, s.unit, s[which]); };
    setSaving(true);
    try {
      await send("next");
      toasts.push({
        kind: "ok", title: `Planned ${rank} between ${a.name} and ${b.name}`, ttl: 9000,
        action: { label: "Undo", run: () => { send("was").catch((error: Error) => toasts.push({ kind: "error", title: "Couldn't put the plans back", body: error.message })); } },
      });
    } catch (error) {
      toasts.push({ kind: "error", title: "Couldn't save the plans", body: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  if (!shown) return <div className="endings-hidden"><WindowEmpty>Paired endings are hidden by your spoiler settings.</WindowEmpty><SpoilerSwitch /></div>;
  if (!endings) return <WindowEmpty>Reading the support data…</WindowEmpty>;
  const row = (p: EndingPair, short?: ShortPair) => (
    <tr key={p.id}>
      <td className="left"><Side side={p.a} part2={part2} /></td>
      <td className="left"><Side side={p.b} part2={part2} /></td>
      <td><Rank rank={short?.now ?? p.rank} /></td>
      <td className="left wrap">
        {short ? <button type="button" className="btn small" disabled={saving} onClick={() => void plan(p.a, p.b, p.rank)}>Plan {p.rank}</button>
          : p.offRoute ? <span className="warn">Not on this run's route</span>
          : p.twice.length ? (
            <span className="ending-twice">
              <span className="warn">In another ending too:</span>
              {p.twice.map((s) => (s.unit ? <button key={s.key} type="button" className="btn small" title={`Open ${s.name}'s plan`} onClick={() => onOpen(s.unit!)}>{s.name}</button> : <span key={s.key}>{s.name}</span>))}
            </span>
          )
          : null}
      </td>
    </tr>
  );
  return (
    <>
      <p className="endings-about muted">Each unit ends the run with one person at most: S with Byleth, or A or A+ between two others.</p>
      <WindowTable className="endings-table" label="Endings">
        <colgroup><col className="who-col" /><col className="who-col" /><col className="rank-col" /><col /></colgroup>
        <tbody>
          <GroupRow columns={COLUMNS}>Planned endings</GroupRow>
          {endings.planned.length ? endings.planned.map((p) => row(p)) : <tr><td className="left quiet" colSpan={COLUMNS}>No plan reaches a paired ending yet.</td></tr>}
        </tbody>
        {endings.could.length > 0 && (
          <tbody>
            <GroupRow columns={COLUMNS}>Planned one rank short of an ending</GroupRow>
            {endings.could.map((p) => row(p, p))}
          </tbody>
        )}
        {endings.none.length > 0 && (
          <tbody>
            <GroupRow columns={COLUMNS}>No ending planned</GroupRow>
            {endings.none.map(({ unit, partners }) => (
              <tr key={unit.key}>
                <td className="left"><UnitCell unit={unit} part2={part2} sub={unit.class_name} link={false} /></td>
                <td className="left wrap" colSpan={COLUMNS - 1}>
                  {partners.length ? (
                    <span className="ending-partners" role="group" aria-label={`Plan an ending for ${unit.name}`}>
                      {partners.map((p) => (
                        <button key={p.unit.key} type="button" className={`btn small${p.taken ? " taken" : ""}`} disabled={saving}
                          title={`Plan ${p.rank} between ${unit.name} and ${p.unit.name}${p.taken ? `, who has an ending planned already` : ""}`}
                          onClick={() => void plan({ key: characterKeyOfUnit(unit)!, name: unit.name, unit }, { key: characterKeyOfUnit(p.unit)!, name: p.unit.name, unit: p.unit }, p.rank)}>
                          {p.taken && <Icon name={CONCEPT_ICON.ending} />}{p.unit.name}
                        </button>
                      ))}
                    </span>
                  ) : <span className="quiet">No one in the army now</span>}
                </td>
              </tr>
            ))}
          </tbody>
        )}
      </WindowTable>
    </>
  );
}
