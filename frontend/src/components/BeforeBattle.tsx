/**
 * The Roster's Before battle window: one list of what to sort out before deploying, unit by unit (beforeBattle.ts).
 * A unit's name opens them on the Roster; a class, item or battalion a line names opens its Archive entry. The limits for "about to run out" and "low endurance" are the player's,
 * kept in this browser.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./before-battle.css";
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type BattleSummary, type RunSummary, type Unit } from "../api";
import { nextChapterClears } from "../nextChapter";
import { battleName, missionChapter } from "./battle/scenarios";
import { useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { armyHealingLine, beforeBattleChecks, countsAsThing, readLimits, withoutArmyHealing, type BeforeBattleLimits, type CheckKind } from "../beforeBattle";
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
import { Portrait } from "./ui";

const LIMITS_KEY = "divine-pulse-before-battle-limits";

const ICON: Record<CheckKind, IconName> = {
  uses: CONCEPT_ICON.worn,
  healing: CONCEPT_ICON.heal,
  rank: CONCEPT_ICON.warning,
  battalion: CONCEPT_ICON.battalion,
  exam: CONCEPT_ICON.classes,
  "exam-level": CONCEPT_ICON.classes,
  level: CONCEPT_ICON.levelUp,
  since: CONCEPT_ICON.history,
};

interface Props {
  units: Unit[];
  runId: string;
  part2: boolean;
  /** Changes when a battle ends, to read the units' levels again. */
  battleVersion: number;
  onOpen: (key: string) => void;
}

export function BeforeBattleButton(props: Props) {
  const [open, setOpen] = useRosterWindow("before-battle");
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="What to sort out before deploying">
        <Icon name={CONCEPT_ICON.checklist} /> Before battle
      </button>
      {open && <BeforeBattleWindow {...props} onOpen={props.onOpen} onClose={() => setOpen(false)} />}
    </>
  );
}

function BeforeBattleWindow({ units, runId, part2, battleVersion, onOpen, onClose }: Props & { onClose: () => void }) {
  const [limits, setLimits] = useKept<BeforeBattleLimits>(LIMITS_KEY, (raw) => readLimits(raw ? safeParse(raw) : null));
  const read = useRunBattles(runId, battleVersion);
  const done = read.state === "ready" ? read.battles : null;
  const levels = useMemo(() => (done ? lastLevels(done) : null), [done]);
  const last = useMemo(() => (done ? lastBattleWithRoster(done) : null), [done]);
  const ref = useReference();
  const ranks = useMemo(() => new Map((ref?.items ?? []).filter((i) => i.rank).map((i) => [i.name, i.rank!] as const)), [ref]);
  const unitChecks = useMemo(() => beforeBattleChecks(units, {
    character: (u) => ref?.characters.find((c) => c.key === characterKeyOfUnit(u)),
    characterKey: characterKeyOfUnit,
    classes: ref?.classes ?? [],
    tidy: tidyAbility,
    battalionEndurance: (u) => battalionReference(ref?.battalions ?? [], u.battalion, u.battalion_id)?.endurance,
    levelOf: (u) => levels?.get(u.key),
    rankOf: (name) => ranks.get(name),
    sinceOf: (u) => {
      const since = sinceLastBattle(u, last);
      return since ? `Since the last battle: ${describeSince(since).join(" · ")}` : null;
    },
  }, limits), [units, ref, levels, limits, ranks, last]);
  const army = useMemo(() => armyHealingLine(units, limits), [units, limits]);
  // Once the army's line says nobody can heal, each unit's "No healing item" would only repeat it.
  const checks = useMemo(() => (army ? withoutArmyHealing(unitChecks) : unitChecks), [army, unitChecks]);
  // Since the last battle is shown with the rest but isn't a thing to sort out.
  const count = checks.reduce((n, c) => n + c.lines.filter(countsAsThing).length, 0) + (army ? 1 : 0);
  const sorting = checks.filter((c) => c.lines.some(countsAsThing)).length;

  const number = (label: string, value: number, max: number, suffix: string, set: (n: number) => void) => (
    <label className="before-battle-limit">
      <span>{label}</span>
      <input type="number" min={0} max={max} value={value} onChange={(e) => set(Number(e.target.value))} />
      <span>{suffix}</span>
    </label>
  );
  const toggle = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label className="before-battle-limit">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Before battle"
      icon={<Icon name={CONCEPT_ICON.checklist} />}
      wide
      className="before-battle"
      footer={
        <div className="before-battle-limits">
          {number("Weapons and items at", limits.usesAtMost, 99, "uses or fewer", (n) => setLimits(readLimits({ ...limits, usesAtMost: n })))}
          {number("Battalions at", limits.endurancePercent, 100, "% endurance or less", (n) => setLimits(readLimits({ ...limits, endurancePercent: n })))}
          {toggle("Weapon ranks", limits.ranks, (on) => setLimits(readLimits({ ...limits, ranks: on })))}
          {toggle("Army healing", limits.armyHealing, (on) => setLimits(readLimits({ ...limits, armyHealing: on })))}
          {toggle("Since the last battle", limits.since, (on) => setLimits(readLimits({ ...limits, since: on })))}
        </div>
      }
    >
      <NextChapterNote runId={runId} battleVersion={battleVersion} />
      <p className="muted small before-battle-note">
        As the game was last read. Levels are from each unit's last recorded battle{read.state === "loading" ? " (reading the run's battles…)" : ""}. Fallen units and units no longer in the army are left out.
      </p>
      {read.state === "error" && <BattlesReadError onRetry={read.retry} />}
      {checks.length === 0 && !army ? (
        <p role="status">Nothing to sort out: everyone is ready.</p>
      ) : (
        <>
          <p className="before-battle-count" role="status">{count === 0 ? "Nothing to sort out: everyone is ready." : `${plural(count, "thing")} to sort out${sorting ? `, for ${plural(sorting, "unit")}` : ""}`}</p>
          {army && <p className="before-battle-army before-battle-healing"><Icon name={ICON.healing} /><span><LinkedDescription text={army.text} /></span></p>}
          <ul className="before-battle-units">
            {checks.map(({ unit, lines }) => (
              <li key={unit.key}>
                <div className="before-battle-who">
                  <button type="button" className="link-btn" onClick={() => onOpen(unit.key)} title={`Open ${unit.name} on the Roster`}>
                    <Portrait unit={unit} part2={part2} size={32} />
                    <b>{unit.name}</b>
                  </button>
                  {unit.class_name && <span className="muted small"><ClassLink name={unit.class_name} /></span>}
                </div>
                <ul className="before-battle-lines">
                  {lines.map((line, i) => (
                    <li key={i} className={`before-battle-${line.kind}`}><Icon name={ICON[line.kind]} /> <CheckLine unit={unit} kind={line.kind} text={line.text} /></li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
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
  const pulses = best.divine_pulses ? `, ${plural(best.divine_pulses, "Divine Pulse")}` : "";
  return (
    <p className="before-battle-next">
      <Icon name={CONCEPT_ICON.turn} /> <span>
        Next: <b>{recordName(best)}</b>. Your best in another run: {plural(best.turn, "turn")}{pulses}, in {best.run_name}
        <span className="muted"> ({plural(next.clears.length, "clear")} in {plural(next.runs, "other run")})</span>
      </span>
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
