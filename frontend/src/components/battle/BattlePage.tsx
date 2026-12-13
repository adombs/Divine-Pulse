/**
 * The Battle page (docs/ui-design.md): the live battle, or a selected recording (#/battle/<id>), in the same views
 * (`BattleView`), marked as a recording. The run's battles and their stats are on the History page. The header says
 * which of the run's rules the battle broke, as History's cards and the Runs page's Ruleset check them.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useContext, useEffect, useMemo, useState } from "react";
import { api, Battle, RunRoute, Unit } from "../../api";
import { PageHeader, StatusChip, Tab } from "../layout";
import { useNav } from "../../nav";
import { Icon } from "../Icon";
import { faceUrl, isCharacterFace, portraitUrl } from "../../portraits";
import { PortraitPhaseContext } from "../../appearance";
import { countedBattle, countedBattles } from "./rosterRule";
import { armyId, enemyId, people, seenEnemies, timeline } from "./model";
import type { MapLook } from "./mapIcons";
import type { CameraPan } from "./camera";
import { MoreStatsTab } from "./MoreStatsTab";
import { OverviewTab } from "./OverviewTab";
import { BattleNav, BattleNavContext, CopySummary, useElapsed } from "./parts";
import { battleName, KIND_LABEL } from "./scenarios";
import { UnitsTab } from "./UnitsTab";
import { ReplayExportButton } from "./ReplayExport";
import { UnitPopup } from "./UnitPopup";
import { isObject } from "./map";
import { factionOf } from "./factions";
import { useSpoiler } from "../../spoilers";
import { personFor, usePortraitData } from "../../persons";
import { rosterUnits } from "../../roster";
import { BATTLE_TAB_KEY, BattleTab, openingTab } from "../../battleTab";
import { keepChoice, storedRaw } from "../../keptChoices";
import { brokeDetail, brokeLabel, withBattle, type BrokeRule } from "../../ruleCheck";
import { useRunRuleMarks } from "../Ruleset";
import { PersonalBestChip } from "./PersonalBests";
import { ToastContext } from "../Toasts";

type View = BattleTab;
/** The history while it loads, one array so More stats doesn't recount on every render. */
const NO_BATTLES: Battle[] = [];

interface Props {
  battle: Battle | null;
  /** A selected finished battle. It stays selected while the user visits other pages. */
  recording: Battle | null;
  runId: string | null;
  /** Bumped whenever battles change (one started, ended or was deleted), to reload the history. */
  version: number;
  units: Unit[];
  part2: boolean;
  /** How units are drawn on the map (Settings > Battle Replay). */
  mapLook: MapLook;
  replaySpeed: number;
  onReplaySpeed: (speed: number) => void;
  /** Whether grouped actions replay together, and how staggered (0-1) (Settings > Battle Replay). */
  groupActions: boolean;
  actionStagger: number;
  /** How the map's camera pans (Settings > Battle map). */
  cameraPan: CameraPan;
  onDeleteRecording: () => void;
  at?: string | null;
  /** A unit whose fall the Overview's replay opens at. */
  fell?: string | null;
  /** A log row (its chronicle key) the Overview's replay opens at. */
  moment?: string | null;
  /** The run's route, for its emblem on exports and the House only rule. */
  route?: RunRoute | null;
  /** The run's name, for exports. */
  runName?: string;
}

export function BattlePage({ battle, recording, runId, version, units, part2, mapLook, replaySpeed, onReplaySpeed, groupActions, actionStagger, cameraPan, onDeleteRecording, at, fell, moment, route, runName }: Props) {
  // The run's battles, for More stats' comparison and the rule check (null until loaded).
  const [history, setHistory] = useState<Battle[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!runId) {
      setHistory([]);
      return () => { cancelled = true; };
    }
    api.battles(runId).then(
      (battles) => { if (!cancelled) setHistory(battles); },
      () => { if (!cancelled) setHistory([]); },
    );
    return () => { cancelled = true; };
  }, [runId, version]);

  const shown = battle ?? recording;
  // The run's rules this battle broke, judged with the battle as shown (a live one changes before it's stored).
  const judged = useMemo(() => (history && shown ? withBattle(history, shown) : null), [history, shown]);
  const marks = useRunRuleMarks(runId, version, judged, units, route);
  const broke = shown ? marks?.get(shown.id) : undefined;
  if (!shown) {
    return (
      <section className="battle-page">
        <PageHeader title="Battle" />
        <p className="muted">Loading battle…</p>
      </section>
    );
  }
  return <><BattleView key={shown.id} battle={shown} live={battle} history={history ?? NO_BATTLES} broke={broke} roster={units} part2={part2} mapLook={mapLook} replaySpeed={replaySpeed} onReplaySpeed={onReplaySpeed} groupActions={groupActions} actionStagger={actionStagger} cameraPan={cameraPan} at={at} fell={fell} moment={moment} route={route} runName={runName} recording={battle ? undefined : { onDelete: onDeleteRecording }} /></>;
}

interface ViewProps {
  battle: Battle;
  /** The battle in progress, if any (a recording offers to jump to it). */
  live: Battle | null;
  history: Battle[];
  /** The run's rules this battle broke (ruleCheck.ts). */
  broke?: readonly BrokeRule[];
  roster: Unit[];
  part2: boolean;
  mapLook: MapLook;
  replaySpeed: number;
  onReplaySpeed: (speed: number) => void;
  /** Whether grouped actions replay together, and how staggered (0-1) (Settings > Battle Replay). */
  groupActions: boolean;
  actionStagger: number;
  cameraPan: CameraPan;
  /** A unit to open the battle at ("Units" with it selected). */
  at?: string | null;
  /** A unit to open the Overview's replay at the fall of. */
  fell?: string | null;
  /** A log row (its chronicle key) to open the Overview's replay at. */
  moment?: string | null;
  /** The run's route, for its emblem on exports. */
  route?: RunRoute | null;
  runName?: string;
  /** Set when this is a selected past battle: delete it. */
  recording?: { onDelete: () => void };
}

/** One battle's views, live or a selected recording. Key it by the battle's id. */
export function BattleView(p: ViewProps) {
  const { at = null, fell = null, moment = null, recording } = p;
  const portraitData = usePortraitData();
  const battle = useMemo(() => ({ ...p.battle, enemy_stats: Object.fromEntries(Object.entries(p.battle.enemy_stats ?? {}).map(([slot, enemy]) => {
    const personId = (enemy as typeof enemy & { person_id?: number | null }).person_id;
    const person = personFor(portraitData, personId);
    return [slot, person?.name && person.face && !isObject(enemy) ? { ...enemy, name: person.name, label: person.name } : enemy];
  })) }), [p.battle, portraitData]);
  const replayRoster = useMemo(() => Object.values(battle.roster_snapshot ?? {}), [battle.roster_snapshot]);
  const [showIdentities] = useSpoiler("identities");
  const [showLaterPortraits] = useSpoiler("portraits");
  const go = useNav().go;
  const [view, setView] = useState<View>(() => openingTab({ at, fell: fell ?? moment, recording: !!recording, raw: storedRaw(BATTLE_TAB_KEY) }));
  // A tab chosen on a recorded battle is where the next one opens.
  const chooseView = (next: View) => {
    setView(next);
    if (recording) keepChoice(BATTLE_TAB_KEY, next);
  };
  // The unit open in the character popup ("a:<key>" / "e:<slot>"), from anywhere on the page, and the one whose card
  // is beside the Units table (units opened there show in that card).
  const [unit, setUnit] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(at ? armyId(at) : null);
  const open = view === "units" ? setPicked : setUnit;
  // Opened again at another unit (a link from History's stats).
  useEffect(() => {
    if (!at) return;
    setPicked(armyId(at));
    setView("units");
  }, [at]);
  // Opened again at a unit's fall (a link from the Roster).
  useEffect(() => {
    if (fell || moment) setView("overview");
  }, [fell, moment]);

  const seconds = useElapsed(battle.started_at, battle.active, battle.seconds, battle.away_s ?? 0);
  const items = useMemo(() => timeline(battle), [battle]);
  // The battle as statistics see it: a guest that isn't on the run's roster is left out of every count (the map, replay, log
  // and unit popups keep showing it).
  const rosterKeys = useMemo(() => new Set(p.roster.map((r) => r.key)), [p.roster]);
  const counted = useMemo(() => countedBattle(battle, rosterKeys), [battle, rosterKeys]);
  const countedItems = useMemo(() => (counted === battle ? items : timeline(counted)), [counted, battle, items]);
  const countedHistory = useMemo(() => countedBattles(p.history, rosterKeys), [p.history, rosterKeys]);
  const who = useMemo(() => people(battle), [battle]);
  const automatic = useContext(PortraitPhaseContext) === "auto";
  const portraits = useMemo(() => {
    // Everyone, from the game's own IDs as of this reading: so a unit that turns up for the first time, changes class
    // or name (Tomas to Solon) or falls has the right face. Your roster's own pick (Byleth's) comes first.
    const out = new Map<string, string | null>();
    for (const u of battle.units) {
      const mine = replayRoster.find((r) => r.key === u.key);
      out.set(armyId(u.key), (mine && portraitUrl({ ...mine, look: u.look ?? mine.look }, p.part2, automatic)) || faceUrl({ character: u.character, classId: u.class_id, female: u.female, name: u.name, seed: u.key, look: u.look }, p.part2, automatic));
    }
    for (const [slot, e] of Object.entries(battle.enemy_stats ?? {})) {
      out.set(enemyId(slot), faceUrl({ character: e.character, classId: e.class_id, female: e.female, name: e.name || e.label, seed: slot }, p.part2, automatic));
    }
    return out;
  }, [replayRoster, p.part2, automatic, battle.units, battle.enemy_stats, showIdentities, showLaterPortraits]);
  // A face from the imported game files, only for an enemy who isn't a known character (a boss or soldier the game gives
  // a face of its own, ahead of a generic one): a character keeps the one portrait it has on every page, whatever its HP.
  const importedFaces = useMemo(() => {
    const out = new Map<string, string>();
    for (const [slot, e] of Object.entries(battle.enemy_stats ?? {})) {
      if (isCharacterFace({ character: e.character, name: e.name || e.label })) continue;
      const id = (e as typeof e & { person_id?: number | null }).person_id;
      const face = isObject(e) ? null : personFor(portraitData, id)?.face;
      if (face) out.set(enemyId(slot), face);
    }
    return out;
  }, [battle.enemy_stats, portraitData]);
  const houses = useMemo(() => {
    const out = new Map<string, string>();
    const set = (id: string, house: string | undefined) => { if (house) out.set(id, house); };
    for (const u of battle.units) {
      // The game's record names each unit's faction, Byleth's included (the Church, whatever house the run chose).
      set(armyId(u.key), factionOf(u.allegiance, u.character));
    }
    for (const [slot, e] of Object.entries(battle.enemy_stats ?? {})) {
      const id = enemyId(slot);
      const masked = /death knight|flame emperor/i.test(e.name || e.label);
      if (masked && !showIdentities) {
        out.set(id, /flame emperor/i.test(e.name || e.label) ? "Flame Emperor Army" : "Affiliation hidden");
        continue;
      }
      set(id, factionOf(e.allegiance, e.character));
    }
    return out;
  }, [battle, showIdentities]);
  const onRosterKeys = useMemo(() => new Set(rosterUnits(p.roster).map((u) => u.key)), [p.roster]);
  const configs = useMemo(() => new Map(replayRoster.map((u) => [u.key, u.ebst_effective])), [replayRoster]);
  const nav: BattleNav = {
    people: who,
    portrait: (id) => portraits.get(id) ?? null,
    importedFace: (id) => importedFaces.get(id) ?? null,
    mapLook: p.mapLook,
    replaySpeed: p.replaySpeed,
    groupActions: p.groupActions,
    actionStagger: p.actionStagger,
    cameraPan: p.cameraPan,
    setReplaySpeed: p.onReplaySpeed,
    ebstConfig: (key) => configs.get(key) ?? null,
    onRoster: (key) => onRosterKeys.has(key),
    house: (id) => houses.get(id),
    open,
  };

  const tabs: Tab<View>[] = [
    { id: "overview", label: "Overview" },
    { id: "units", label: "Units", count: battle.units.length + seenEnemies(battle).filter((e) => !isObject(e)).length },
    { id: "more", label: "More Stats" },
  ];
  const ended = !battle.active;
  const name = battleName(battle);

  return (
    <BattleNavContext.Provider value={nav}>
      <section className="battle-page fit">
        <PageHeader
          title={name.title}
          status={
            <span className="battle-meta">
              {!recording && !ended && <StatusChip tone="live">Live</StatusChip>}
              {name.kind && <StatusChip>{KIND_LABEL[name.kind]}</StatusChip>}
              {!!p.broke?.length && <StatusChip tone="warn" title={brokeDetail(p.broke)}>{brokeLabel(p.broke)}</StatusChip>}
              <PersonalBestChip battle={battle} />
              {name.place && <span className="battle-place">{name.place}</span>}
              {recording && <span className="battle-date">{new Date(battle.started_at).toLocaleString()}</span>}
            </span>
          }
          actions={
            <>
              {recording && p.live && (
                <button type="button" className="btn small primary" onClick={() => go({ page: "battle" })}>
                  Live Battle
                </button>
              )}
              {!recording && !ended && <MiniWindowButton />}
              <ReplayExportButton battle={battle} route={p.route} runName={p.runName} units={p.roster} part2={p.part2} history={p.history} />
              <CopySummary battle={counted} seconds={seconds} />
              {recording && (
                <button type="button" className="btn small danger" onClick={recording.onDelete} title="Delete this battle from the history">
                  <Icon name={CONCEPT_ICON.delete} /> Delete
                </button>
              )}
            </>
          }
          tabs={tabs}
          tab={view}
          onTab={chooseView}
        />
        <div key={view} className={`battle-body view-${view} view-enter`}>
          {view === "overview" && <OverviewTab battle={battle} items={items} seconds={seconds} fell={fell} moment={moment} />}
          {view === "units" && <UnitsTab battle={battle} items={items} selected={picked} onSelect={setPicked} roster={p.roster} part2={p.part2} />}
          {view === "more" && <MoreStatsTab battle={counted} items={countedItems} seconds={seconds} history={countedHistory} />}
        </div>
        <UnitPopup battle={battle} items={items} id={unit} onClose={() => setUnit(null)} roster={p.roster} part2={p.part2} />
      </section>
    </BattleNavContext.Provider>
  );
}

/** Mini window: the live battle in a small window above the game (the desktop app only). */
function MiniWindowButton() {
  const [desktop, setDesktop] = useState(false);
  const toasts = useContext(ToastContext);
  useEffect(() => { void api.about().then((info) => setDesktop(info.desktop)).catch(() => {}); }, []);
  if (!desktop) return null;
  const open = () => { void api.openMiniWindow().catch(() => toasts?.push({ kind: "error", title: "Couldn't open the mini window" })); };
  return (
    <button type="button" className="btn small" onClick={open} title="Keep this battle in a small window above the game">
      Mini window
    </button>
  );
}
