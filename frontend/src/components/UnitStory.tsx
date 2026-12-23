/**
 * A unit's Story (#594): their whole run in one Roster window, battle by battle (unitStory.ts), with totals, their
 * level and stats over the run as small charts, class changes, MVPs and falls. Opened from the unit's card (or s on the
 * Roster); a battle opens its replay, at the fall when they fell there.
 */
import "./unit-story.css";
import { useMemo } from "react";
import type { Battle, Unit } from "../api";
import { CONCEPT_ICON } from "../icons/concepts";
import { useNav } from "../nav";
import { plural } from "../format";
import { useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { sparkPoints, unitStory, type StoryBattle, type StorySeries } from "../unitStory";
import { characterStats } from "./battle/stats";
import { battleName } from "./battle/scenarios";
import { isLost } from "./battle/marks";
import { BattlesReadError } from "./BattlesReadError";
import { Icon, IconButton } from "./Icon";
import { ClassLink } from "./Links";
import { Modal } from "./Modal";
import { Portrait } from "./ui";

const num = (n: number | null) => (n === null ? "—" : n.toLocaleString());

function storyBattles(unitKey: string, battles: Battle[]): StoryBattle[] {
  const stats = characterStats(battles).find((c) => c.key === unitKey);
  return (stats?.appearances ?? []).map(({ battle, unit, defeats, mvp }) => ({
    id: battle.id, title: battleName(battle).title || "Unnamed battle", startedAt: battle.started_at, live: !!battle.active || !battle.ended_at,
    className: unit.class_name, startLevel: unit.start_level, level: unit.level, levelUps: unit.level_ups, gains: unit.gains,
    defeats, dealt: unit.damage_dealt, taken: unit.damage_taken, mvp, lost: isLost(unit), adjutant: !!unit.adjutant_of, now: unit.now,
  }));
}

interface Props { unit: Unit; runId: string; battleVersion: number; part2: boolean }

export function UnitStoryButton(props: Props) {
  const { unit } = props;
  const [open, setOpen] = useRosterWindow("unit-story");
  return (
    <>
      <IconButton icon={CONCEPT_ICON.chronicle} label={`${unit.name}'s story: every battle of the run`} className="card-story" onClick={() => setOpen(true)} />
      {open && <UnitStoryWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function Spark({ series }: { series: StorySeries }) {
  const first = series.values[0];
  const last = series.values[series.values.length - 1];
  const change = last - first;
  return (
    <figure className="story-spark" aria-label={`${series.label}: ${first} to ${last} over ${plural(series.values.length, "battle")}`}>
      <figcaption>{series.label}</figcaption>
      <svg viewBox="-2 -2 104 24" preserveAspectRatio="none" aria-hidden="true"><polyline points={sparkPoints(series.values, 100, 20)} /></svg>
      <span className="story-spark-values">{first} → <b>{last}</b>{change > 0 && <small> +{change}</small>}</span>
    </figure>
  );
}

export function UnitStoryWindow({ unit, runId, battleVersion, part2, onClose }: Props & { onClose: () => void }) {
  const nav = useNav();
  const read = useRunBattles(runId, battleVersion);
  const battles = read.state === "ready" ? read.battles : null;
  const story = useMemo(() => (battles ? unitStory(storyBattles(unit.key, battles)) : null), [unit.key, battles]);
  const t = story?.totals;
  return (
    <Modal open onClose={onClose} wide title={`${unit.name}'s story`} icon={<Icon name={CONCEPT_ICON.chronicle} />} className="unit-story">
      {read.state === "error" ? <BattlesReadError onRetry={read.retry} /> : !story ? <p className="muted">Reading the run's battles…</p> : !story.rows.length ? (
        <p className="muted">{unit.name} hasn't fought in a recorded battle of this run yet.</p>
      ) : <>
        <header className="story-head">
          <Portrait unit={unit} part2={part2} size={56} />
          <dl className="story-totals">
            <div><dt>Battles</dt><dd>{t!.battles}</dd></div>
            <div><dt>Defeated</dt><dd>{num(t!.defeats)}</dd></div>
            <div><dt>Damage dealt</dt><dd>{num(t!.dealt)}</dd></div>
            <div><dt>Damage taken</dt><dd>{num(t!.taken)}</dd></div>
            <div><dt>MVP</dt><dd>{t!.mvps}</dd></div>
            <div><dt>Level-ups</dt><dd>{t!.levelUps}</dd></div>
            {t!.lost > 0 && <div><dt>Fell or retreated</dt><dd>{t!.lost}</dd></div>}
          </dl>
          {t!.classes.length > 0 && <p className="story-classes">{t!.classes.map((c, i) => <span key={c}>{i > 0 && " → "}<ClassLink name={c} /></span>)}</p>}
        </header>
        {story.rows.length > 1 && <section className="story-charts" aria-label="Over the run">
          {story.series.map((s) => <Spark key={s.key} series={s} />)}
        </section>}
        <table className="story-table">
          <thead><tr><th scope="col">Battle</th><th scope="col">Class</th><th scope="col" className="num">Lv</th><th scope="col" className="num">Defeated</th><th scope="col" className="num">Dealt</th><th scope="col" className="num">Taken</th><th scope="col">Grew</th><th scope="col" aria-label="MVP or fell" /></tr></thead>
          <tbody>
            {story.rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  <button type="button" className="link-btn" title={r.lost ? "Open the replay at the fall" : "Open the battle's replay"} onClick={() => { onClose(); nav.go({ page: "battle", id: r.id, ...(r.lost ? { fell: unit.key } : {}) }); }}>{r.title}</button>
                  <small>{new Date(r.startedAt).toLocaleDateString()}{r.live ? " · in progress" : ""}{r.adjutant ? " · adjutant" : ""}</small>
                </th>
                <td>{r.className ? <ClassLink name={r.className} /> : "—"}{r.classBefore && <small className="story-change">from {r.classBefore}</small>}</td>
                <td className="num">{r.level > r.startLevel ? <>{r.startLevel}→<b>{r.level}</b></> : r.level}</td>
                <td className="num">{num(r.defeats)}</td>
                <td className="num">{num(r.dealt)}</td>
                <td className="num">{num(r.taken)}</td>
                <td className="story-gains">{r.gainsText || "—"}</td>
                <td className="story-marks">
                  {r.mvp && <span className="story-mvp" title="Defeated the most in this battle">MVP</span>}
                  {r.lost && <span className="story-lost" title="Ended the battle off the map: fell or retreated"><Icon name={CONCEPT_ICON.fell} />Fell</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </>}
    </Modal>
  );
}
