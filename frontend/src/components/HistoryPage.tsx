/**
 * History (#/history): the run's numbers and record, its battles as cards, standout records and each character over
 * the run (a character's at #/history/stats/<unit key>, so other pages can link to them). Past battles open on the
 * Battle page (#/battle/<id>), where the selected recording stays available while navigating. A card says which of the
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
import { StatsTab } from "./battle/StatsTab";
import { RunStatsPopup } from "./battle/RunStatsPopup";
import { runBattles } from "./battle/stats";
import { countedBattles } from "./battle/rosterRule";
import { ChronicleButton } from "./battle/ChronicleButton";
import { focusStep, usePageKeys } from "./Shortcuts";

interface Props {
  runId: string | null;
  live: Battle | null;
  /** Bumped whenever battles change, to reload. */
  version: number;
  units: Unit[];
  part2: boolean;
  /** The run's route, for the House only rule. */
  route?: RunRoute | null;
  onOpenRecording: (battle: Battle, at?: string) => void;
}

/** No run: no battles. */
const NO_BATTLES: Battle[] = [];

export function HistoryPage({ runId, live, version, units, part2, route, onOpenRecording }: Props) {
  const nav = useNav();
  // The run's battles, read once per battle version and shared with the Roster's windows (runBattles.ts).
  const read = useRunBattles(runId, version);
  const history = !runId ? NO_BATTLES : read.state === "ready" ? read.battles : null;
  const error = !!runId && read.state === "error";
  // j and k move through the battle cards; Enter opens the one with the focus (shortcuts.ts).
  usePageKeys({ j: () => focusStep(".bc-open", 1), k: () => focusStep(".bc-open", -1) });
  const [stats, setStats] = useState<"battles" | "characters" | null>(null);
  // The run's rules, to mark the battles that broke one.
  const broke = useRunRuleMarks(runId, version, history, units, route);
  const roster = useMemo(() => new Map(units.map((u) => [u.key, u])), [units]);
  // Statistics see only the units that count for the run (a guest counts once it's on the roster).
  const battles = useMemo(() => history === null ? null : countedBattles(runBattles(history, live?.run_id === runId ? live : null), new Set(roster.keys())), [history, live, runId, roster]);
  const { tab, id } = nav.route;

  return (
    <section className="history-page">
      <PageHeader title="History" actions={<ChronicleButton battles={battles} units={units} onOpen={(b) => onOpenRecording(history?.find((h) => h.id === b.id) ?? b)} />} />
      <StatsTab
        history={battles}
        runId={runId}
        onStats={() => setStats("characters")}
        roster={units}
        part2={part2}
        selected={tab === "stats" ? (id ?? null) : null}
        onSelect={(key, replace) => nav.go({ page: "history", tab: "stats", id: key }, { replace })}
        onOpen={(battleId, key) => {
          const battle = history?.find((b) => b.id === battleId);
          if (battle) onOpenRecording(battle, key);
        }}
        battlesSection={<>{error ? <BattlesReadError onRetry={read.retry} /> : <BattleCards history={history?.filter((b) => !b.active && b.id !== live?.id) ?? null} live={live?.run_id === runId ? live : null} roster={roster} part2={part2} broke={broke} onOpenRecording={onOpenRecording} onStats={() => setStats("battles")} />}</>}
      />
      <RunStatsPopup kind={stats} onClose={() => setStats(null)} battles={battles} error={error} onRetry={read.retry} />
    </section>
  );
}
