/**
 * A unit's Story (#594): their whole run in one Roster window, battle by battle (unitStory.ts), with totals, their
 * level and stats over the run as small charts, class changes, the battles they were the top unit in and falls. Opened from the unit's card (or s on the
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
import { WindowEmpty, WindowTable } from "./rosterWindowParts";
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
    <figure className="story-spark" aria-label={`${series.label}: ${first} to ${last} over ${plural(series.values.length - 1, "battle")}`}>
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
      {read.state === "error" ? <BattlesReadError onRetry={read.retry} /> : !story ? <p className="muted" role="status">Loading battles…</p> : !story.rows.length ? (
        <WindowEmpty>{unit.name} hasn't fought in a recorded battle yet</WindowEmpty>
      ) : <>
        <header className="story-head">
          <Portrait unit={unit} part2={part2} size={56} />
          <dl className="story-totals">
            <div><dt>Battles</dt><dd>{t!.battles}</dd></div>
            <div><dt>Kills</dt><dd>{num(t!.defeats)}</dd></div>
            <div><dt>Damage dealt</dt><dd>{num(t!.dealt)}</dd></div>
            <div><dt>Damage taken</dt><dd>{num(t!.taken)}</dd></div>
            <div><dt title="Battles in which they killed the most">Top unit</dt><dd>{t!.mvps}</dd></div>
            <div><dt>Level-ups</dt><dd>{t!.levelUps}</dd></div>
            {t!.lost > 0 && <div><dt title="Battles they ended off the map (fell or retreated)">Fell</dt><dd>{t!.lost}</dd></div>}
          </dl>
          {t!.classes.length > 0 && <p className="story-classes">{t!.classes.map((c, i) => <span key={c}>{i > 0 && " → "}<ClassLink name={c} /></span>)}</p>}
        </header>
        {story.rows.length > 1 && <section className="story-charts" aria-label="Over the run">
          {story.series.map((s) => <Spark key={s.key} series={s} />)}
        </section>}
        <WindowTable className="story-table" label={`${unit.name}'s battles`}>
          <thead>
            <tr>
              <th className="left" scope="col">Battle</th>
              <th className="left" scope="col">Class</th>
              <th scope="col">Level</th>
              <th scope="col">Kills</th>
              <th scope="col">Dealt</th>
              <th scope="col">Taken</th>
              <th className="left" scope="col">Grew</th>
              <th scope="col"><span className="sr-only">Top unit or fell</span></th>
            </tr>
          </thead>
          <tbody>
            {story.rows.map((r) => (
              <tr key={r.id}>
                <td className="left wrap">
                  <span className="who-text">
                    <button type="button" className="link-btn who-name" title={r.lost ? "Open the replay at the fall" : "Open the battle's replay"} onClick={() => nav.go({ page: "battle", id: r.id, ...(r.lost ? { fell: unit.key } : {}) })}>{r.title}</button>
                    <span className="who-class">{new Date(r.startedAt).toLocaleDateString()}{r.live ? " · in progress" : ""}{r.adjutant ? " · adjutant" : ""}</span>
                  </span>
                </td>
                <td className="left">
                  <span className="who-text">
                    <span>{r.className ? <ClassLink name={r.className} /> : <span className="quiet">—</span>}</span>
                    {r.classBefore && <span className="who-class">from {r.classBefore}</span>}
                  </span>
                </td>
                <td className="num">{r.level > r.startLevel ? <>{r.startLevel}→<b>{r.level}</b></> : r.level}</td>
                <td className="num">{num(r.defeats)}</td>
                <td className="num">{num(r.dealt)}</td>
                <td className="num">{num(r.taken)}</td>
                <td className="left wrap story-gains">{r.gainsText.replaceAll(" +", "\u00a0+") || <span className="quiet">—</span>}</td>
                <td className="story-marks">
                  {r.mvp && <span className="story-mvp" title="Most kills in the battle">Top</span>}
                  {r.lost && <span className="story-lost" title="Ended the battle off the map: fell or retreated"><Icon name={CONCEPT_ICON.fell} />Fell</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </WindowTable>
      </>}
    </Modal>
  );
}
