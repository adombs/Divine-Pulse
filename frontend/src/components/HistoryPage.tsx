/**
 * History (#/history). The Overview: the run's numbers and record, its battles as cards, standout records and each
 * character over the run (a character's at #/history/stats/<unit key>, so other pages can link to them). Its other views
 * are tabs (#/history/personal-bests, achievements, battalions, bookmarks: historyTabs.ts); Search Logs (?q=) and the
 * Chronicle open in windows. Past battles open on the Battle page (#/battle/<id>), where the selected recording stays available while navigating. A card says which of the
 * run's rules its battle broke, as the Runs page's Ruleset checks them.
 */
import { useMemo, useState } from "react";
import type { Battle, Unit, RunRoute } from "../api";
import { useRunBattles } from "../runBattles";
import { BattlesReadError } from "./BattlesReadError";
import { useRunRuleMarks } from "./Ruleset";
import { useNav } from "../nav";
import { PageHeader } from "./layout";
import { BattleCards } from "./battle/BattleCards";
import { AchievementsSection } from "./battle/AchievementsSection";
import { BattalionsSection } from "./battle/BattalionsSection";
import { noteOf } from "./battle/BattleNote";
import { BookmarksSection } from "./battle/Bookmarks";
import { LogSearchWindow } from "./battle/LogSearch";
import { PersonalBestsSection } from "./battle/PersonalBests";
import { StatsTab } from "./battle/StatsTab";
import { RunStatsPopup } from "./battle/RunStatsPopup";
import { runBattles } from "./battle/stats";
import { countedBattles } from "./battle/rosterRule";
import { ChronicleButton } from "./battle/ChronicleButton";
import { RecapButton } from "./battle/RecapPicture";
import { focusStep, usePageKeys } from "./Shortcuts";
import { Icon } from "./Icon";
import { CONCEPT_ICON } from "../icons/concepts";
import { HISTORY_TABS, historyTab } from "../historyTabs";

interface Props {
  runId: string | null;
  live: Battle | null;
  /** Bumped whenever battles change, to reload. */
  version: number;
  units: Unit[];
  part2: boolean;
  /** The run's name, for its pictures. */
  runName?: string;
  /** The run's route, for the House only rule. */
  route?: RunRoute | null;
  onOpenRecording: (battle: Battle, at?: string) => void;
}

/** No run: no battles. */
const NO_BATTLES: Battle[] = [];

export function HistoryPage({ runId, live, version, units, part2, runName, route, onOpenRecording }: Props) {
  const nav = useNav();
  // The run's battles, read once per battle version and shared with the Roster's windows (runBattles.ts).
  const read = useRunBattles(runId, version);
  const loaded = !runId ? NO_BATTLES : read.state === "ready" ? read.battles : null;
  // A note written since the battles were read shows on the cards, in the Chronicle and in Search Logs.
  const history = useMemo(() => loaded?.map((b) => (noteOf(b) === (b.note ?? null) ? b : { ...b, note: noteOf(b) })) ?? null, [loaded]);
  const error = !!runId && read.state === "error";
  // j and k move through the battle cards; Enter opens the one with the focus (shortcuts.ts).
  usePageKeys({ j: () => focusStep(".bc-open", 1), k: () => focusStep(".bc-open", -1) });
  const [stats, setStats] = useState<"battles" | "characters" | null>(null);
  // The run's rules, to mark the battles that broke one.
  const broke = useRunRuleMarks(runId, version, history, units, route);
  const roster = useMemo(() => new Map(units.map((u) => [u.key, u])), [units]);
  // Statistics see only the units that count for the run (a guest counts once it's on the roster).
  const battles = useMemo(() => history === null ? null : countedBattles(runBattles(history, live?.run_id === runId ? live : null), new Set(roster.keys())), [history, live, runId, roster]);
  const { tab, id, q } = nav.route;
  const view = historyTab(tab);
  const [searching, setSearching] = useState(q !== undefined);
  const recorded = !!battles?.some((b) => b.ended_at && !b.active);
  const openBattle = (battleId: string, key?: string) => {
    const battle = history?.find((b) => b.id === battleId);
    if (battle) onOpenRecording(battle, key);
  };

  return (
    <section className="history-page">
      <PageHeader title="History" tabs={HISTORY_TABS} tab={view} onTab={(t) => nav.go({ page: "history", tab: t === "overview" ? undefined : t })} actions={<>
        <button type="button" className="btn small" onClick={() => setSearching(true)} disabled={!recorded} title={recorded ? "Search every battle's log" : "Record a battle first"}>
          <Icon name={CONCEPT_ICON.search} /> Search Logs
        </button>
        <RecapButton battles={battles} units={units} runId={runId} runName={runName} route={route} />
        <ChronicleButton battles={battles} units={units} route={route} onOpen={(b) => onOpenRecording(history?.find((h) => h.id === b.id) ?? b)} />
      </>} />
      {error ? <BattlesReadError onRetry={read.retry} />
        : view === "overview" ? (
          <StatsTab
            history={battles}
            onStats={() => setStats("characters")}
            roster={units}
            part2={part2}
            selected={tab === "stats" ? (id ?? null) : null}
            onSelect={(key, replace) => nav.go({ page: "history", tab: "stats", id: key }, { replace })}
            onOpen={openBattle}
            battlesSection={<BattleCards history={history?.filter((b) => !b.active && b.id !== live?.id) ?? null} live={live?.run_id === runId ? live : null} roster={roster} part2={part2} runName={runName} broke={broke} onOpenRecording={onOpenRecording} onStats={() => setStats("battles")} />}
          />
        ) : (
          <div className="history-view" key={view}>
            {battles === null ? <p className="muted" role="status">Loading battles…</p>
              : view === "personal-bests" ? <PersonalBestsSection version={version} runId={runId} />
              : view === "achievements" ? <AchievementsSection battles={battles} units={units} runName={runName} onOpen={openBattle} />
              : view === "battalions" ? <BattalionsSection battles={battles} roster={units} onOpen={openBattle} />
              : <BookmarksSection battles={battles} />}
          </div>
        )}
      {battles && <LogSearchWindow
        battles={battles}
        open={searching}
        initial={q ?? ""}
        onClose={() => { setSearching(false); if (q !== undefined) nav.go({ page: "history", tab, id }, { replace: true }); }}
        onOpen={(hit, query) => {
          // The search stays in this page's address, so Back opens it again.
          nav.go({ page: "history", tab, id, q: query }, { replace: true });
          nav.go(hit.note ? { page: "battle", id: hit.battle.id } : { page: "battle", id: hit.battle.id, moment: hit.key });
        }}
      />}
      <RunStatsPopup kind={stats} onClose={() => setStats(null)} battles={battles} error={error} onRetry={read.retry} />
    </section>
  );
}
