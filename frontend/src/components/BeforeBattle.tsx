/**
 * The Roster's Before battle window: what to sort out before deploying, unit by unit (beforeBattle.ts), and what
 * changed since the last battle. A unit's name opens them on the Roster; a class, item or battalion a line names opens its
 * Archive entry. The limits along the bottom are the player's, kept in this browser.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./before-battle.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Battle, type BattleSummary, type RunSummary, type Unit } from "../api";
import { nextChapterClears } from "../nextChapter";
import { battleName, missionChapter } from "./battle/scenarios";
import { useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { armyHealingLine, beforeBattleChecks, countsAsThing, readLimits, withoutArmyHealing, type BeforeBattleLimits, type CheckKind, type UnitChecks } from "../beforeBattle";
import { describeSince, lastBattleWithRoster, sinceLastBattle } from "./character/sinceLastBattle";
import { useKept } from "../keptChoices";
import { lastLevels } from "../classTakers";
import { characterKeyOfUnit } from "../portraits";
import { useReference } from "../reference/types";
import { battalionReference } from "../reference/battalions";
import { tidyAbility } from "../appearance";
import { plural } from "../format";
import { Icon, type IconName } from "./Icon";
import { BattlesReadError } from "./BattlesReadError";
import { BattalionLink, ClassLink, LinkedDescription } from "./Links";
import { Modal } from "./Modal";
import { UnitCell, WindowEmpty, WindowTable } from "./rosterWindowParts";

const LIMITS_KEY = "divine-pulse-before-battle-limits";

const ICON: Record<CheckKind, IconName> = {
  uses: CONCEPT_ICON.worn,
  healing: CONCEPT_ICON.heal,
  rank: CONCEPT_ICON.warning,
  battalion: CONCEPT_ICON.battalion,
  exam: CONCEPT_ICON.classes,
  since: CONCEPT_ICON.history,
};

interface Props {
  units: Unit[];
  runId: string;
  part2: boolean;
  /** Changes when a battle ends, to read the units' levels again. */
  battleVersion: number;
}

export function BeforeBattleButton(props: Props) {
  const [open, setOpen] = useRosterWindow("before-battle");
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="What to sort out before deploying">
        <Icon name={CONCEPT_ICON.checklist} /> Before battle
      </button>
      {open && <BeforeBattleWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function BeforeBattleWindow({ units, runId, part2, battleVersion, onClose }: Props & { onClose: () => void }) {
  const [limits, setLimits] = useKept<BeforeBattleLimits>(LIMITS_KEY, (raw) => readLimits(raw ? safeParse(raw) : null));
  const read = useRunBattles(runId, battleVersion);
  const done = read.state === "ready" ? read.battles : null;
  const levels = useMemo(() => (done ? lastLevels(done) : null), [done]);
  const last = useMemo(() => (done ? lastBattleWithRoster(done) : null), [done]);
  const ref = useReference();
  const items = useMemo(() => new Map((ref?.items ?? []).map((i) => [i.name, i] as const)), [ref]);
  const unitChecks = useMemo(() => beforeBattleChecks(units, {
    character: (u) => ref?.characters.find((c) => c.key === characterKeyOfUnit(u)),
    characterKey: characterKeyOfUnit,
    classes: ref?.classes ?? [],
    tidy: tidyAbility,
    battalionEndurance: (u) => battalionReference(ref?.battalions ?? [], u.battalion, u.battalion_id)?.endurance,
    levelOf: (u) => levels?.get(u.key),
    rankOf: (name) => items.get(name)?.rank,
    fullOf: (name) => items.get(name)?.uses,
    sinceOf: (u) => {
      const since = sinceLastBattle(u, last);
      return since ? describeSince(since).join(" · ") : null;
    },
  }, limits), [units, ref, levels, limits, items, last]);
  const army = useMemo(() => armyHealingLine(units, limits), [units, limits]);
  // Once the army's line says nobody can heal, each unit's "No healing item" would only repeat it. Units with something
  // to sort out come first, then those only something changed for.
  const checks = useMemo(() => {
    const all = army ? withoutArmyHealing(unitChecks) : unitChecks;
    const sorting = (c: UnitChecks) => c.lines.some(countsAsThing);
    return [...all.filter(sorting), ...all.filter((c) => !sorting(c))];
  }, [army, unitChecks]);
  const nothing = !army && !checks.some((c) => c.lines.some(countsAsThing));

  const set = (change: Partial<BeforeBattleLimits>) => setLimits(readLimits({ ...limits, ...change }));
  const toggle = (label: string, on: boolean, change: (on: boolean) => void) => (
    <label><input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} />{label}</label>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Before battle"
      wide
      className="before-battle"
      actions={<NextChapterNote runId={runId} battleVersion={battleVersion} />}
      footer={
        <>
          <LimitBox label="Weapons at" unit="uses" value={limits.usesAtMost} max={99} onChange={(usesAtMost) => set({ usesAtMost })} />
          <LimitBox label="Battalions at" unit="% endurance" value={limits.endurancePercent} max={100} onChange={(endurancePercent) => set({ endurancePercent })} />
          {toggle("Weapon ranks", limits.ranks, (ranks) => set({ ranks }))}
          {toggle("Army healing", limits.armyHealing, (armyHealing) => set({ armyHealing }))}
          {toggle("Since the last battle", limits.since, (since) => set({ since }))}
        </>
      }
    >
      {read.state === "error" && <BattlesReadError onRetry={read.retry} />}
      {nothing && read.state === "ready" && <WindowEmpty>Nothing to sort out</WindowEmpty>}
      {(army || checks.length > 0) && (
        <WindowTable className="before-battle-table" label="Before battle">
          <thead>
            <tr>
              <th className="left" scope="col">Unit</th>
              <th className="left" scope="col">To sort out</th>
              {limits.since && <th className="left" scope="col">Since the last battle</th>}
            </tr>
          </thead>
          <tbody>
            {army && (
              <tr>
                <td className="left"><span className="who"><span className="before-battle-army"><Icon name={CONCEPT_ICON.roster} /></span><span className="who-name">The army</span></span></td>
                <td className="left wrap" colSpan={limits.since ? 2 : 1}><Line kind="healing">{army.text}</Line></td>
              </tr>
            )}
            {checks.map(({ unit, lines }) => {
              const things = lines.filter(countsAsThing);
              const since = lines.find((l) => l.kind === "since");
              return (
                <tr key={unit.key}>
                  <td className="left"><UnitCell unit={unit} part2={part2} sub={unit.class_name && <ClassLink name={unit.class_name} />} /></td>
                  <td className="left wrap">
                    {things.length ? things.map((line, i) => <Line key={i} kind={line.kind}><CheckLine unit={unit} kind={line.kind} text={line.text} /></Line>) : <span className="quiet">—</span>}
                  </td>
                  {limits.since && <td className="left wrap quiet">{since ? <span className="before-battle-since" title={since.text}><CheckLine unit={unit} kind="since" text={since.text} /></span> : "—"}</td>}
                </tr>
              );
            })}
          </tbody>
        </WindowTable>
      )}
    </Modal>
  );
}

/** One thing to sort out: green when it is good news (an exam ready), amber otherwise. */
const Line = ({ kind, children }: { kind: CheckKind; children: ReactNode }) => (
  <span className="before-battle-line"><Icon name={ICON[kind]} className={kind === "exam" ? "good" : "warn"} />{children}</span>
);

/** A limit typed as a number: it counts once it is one, and an emptied box goes back to what it was. */
function LimitBox({ label, unit, value, max, onChange }: { label: string; unit: string; value: number; max: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label>
      {label}
      <input
        type="number"
        min={0}
        max={max}
        value={typed ?? value}
        onChange={(e) => {
          setTyped(e.target.value);
          if (e.target.value !== "") onChange(Number(e.target.value));
        }}
        onBlur={() => setTyped(null)}
      />
      {unit}
    </label>
  );
}

/** A battle record named as History names it ("Chapter 5: Tempest of Swords"). */
const recordName = (r: BattleSummary) => battleName({ scenario: r.scenario, quest: r.quest, map_name: r.map_name, route: r.route, units: [] } as unknown as Battle).title;

/**
 * The next main-story chapter and the player's own best clear of it in another run: a reminder of what's coming that
 * names only what they've already played. Nothing shows until a record exists.
 */
function NextChapterNote({ runId, battleVersion }: { runId: string; battleVersion: number }) {
  const [records, setRecords] = useState<BattleSummary[] | null>(null);
  const [run, setRun] = useState<RunSummary | null>(null);
  // Read when the window opens and after each battle: the run's last chapter, and every run's records.
  useEffect(() => {
    let live = true;
    Promise.all([api.battleRecords(), api.runs()]).then(
      ([r, list]) => { if (live) { setRecords(r); setRun(list.runs.find((x) => x.id === runId) ?? null); } },
      () => { if (live) setRecords(null); },
    );
    return () => { live = false; };
  }, [runId, battleVersion]);
  const next = useMemo(() => (run && records ? nextChapterClears(run, records, missionChapter) : null), [run, records]);
  if (!next) return null;
  const best = next.clears[0];
  return (
    <p className="before-battle-next">
      <span className="quiet">Next</span> <b>{recordName(best)}</b> <span className="quiet">Best</span> <span>{plural(best.turn, "turn")}{best.divine_pulses ? `, ${plural(best.divine_pulses, "Divine Pulse")}` : ""} <span className="quiet">in {best.run_name}</span></span>
    </p>
  );
}

/** A check's line with its names linked: the unit's battalion, and the items and classes the line names. */
export function CheckLine({ unit, kind, text }: { unit: Unit; kind: CheckKind; text: string }) {
  const battalion = unit.battalion;
  if (kind === "battalion" && battalion && text.startsWith(battalion)) return <span><BattalionLink name={battalion} /><LinkedDescription text={text.slice(battalion.length)} /></span>;
  return <span><LinkedDescription text={text} /></span>;
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
