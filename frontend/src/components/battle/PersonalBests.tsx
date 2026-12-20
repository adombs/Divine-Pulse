/**
 * Personal bests across every run (battleRecords.ts): the Battle page's chip saying how this clear stands against the
 * player's other clears ("Fewest turns", "Best: 6 turns, 14:05"), and History's Personal bests section, each battle's fewest
 * turns and fastest clear with links to those battles. History starts from the run on screen (This run): its battles in the
 * order it fought them, its own clear beside the best, and the next main-story chapter's best as a target; All battles
 * brings back every run's list.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./personal-bests.css";
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type BattleSummary, type RunSummary } from "../../api";
import { clearStanding, personalBests, runBests, type PersonalBest, type RunBest } from "../../battleRecords";
import { nextChapterClears } from "../../nextChapter";
import { readKeptOne, useKept } from "../../keptChoices";
import { Icon } from "../Icon";
import { Segmented } from "../ui";
import { clock, plural } from "../../format";
import { useNav } from "../../nav";
import { Section, StatusChip } from "../layout";
import { battleName, missionChapter } from "./scenarios";

/** Every run's clears, read again when `version` changes (a battle ended or was removed). Null until read. */
export function useBattleRecords(version: unknown): BattleSummary[] | null {
  const [records, setRecords] = useState<BattleSummary[] | null>(null);
  useEffect(() => {
    let live = true;
    api.battleRecords().then((r) => { if (live) setRecords(r); }, () => { if (live) setRecords(null); });
    return () => { live = false; };
  }, [version]);
  return records;
}

const turns = (n: number) => plural(n, "turn");
const where = (r: BattleSummary) => `${r.run_name}, ${new Date(r.started_at).toLocaleDateString()}`;

/** How this clear stands against the player's others of the same battle; nothing for a first clear. */
export function PersonalBestChip({ battle }: { battle: Battle }) {
  const records = useBattleRecords(`${battle.id}:${battle.active}`);
  const standing = useMemo(() => (records ? clearStanding(records, battle) : null), [records, battle]);
  if (!standing?.bestTurns || !standing.bestTime) return null;
  const best = `Best of your other clears: ${turns(standing.bestTurns.turn)} (${where(standing.bestTurns)}); fastest ${clock(standing.bestTime.seconds)} (${where(standing.bestTime)})`;
  if (standing.recordTurns || standing.recordTime) {
    const what = standing.recordTurns && standing.recordTime ? "Fewest turns and fastest clear" : standing.recordTurns ? "Fewest turns" : "Fastest clear";
    return <StatusChip tone="good" title={best}>{what}</StatusChip>;
  }
  return <StatusChip title={best}>Best: {turns(standing.bestTurns.turn)}, {clock(standing.bestTime.seconds)}</StatusChip>;
}

/** A clear as the Battle page names it. */
const nameOf = (r: BattleSummary) => battleName({ scenario: r.scenario, quest: r.quest, map_name: r.map_name, route: r.route, units: [] } as unknown as Battle).title;

/** A row of This run, with the run's own clear. */
const isRunBest = (b: PersonalBest | RunBest): b is RunBest => "mine" in b;

/** Rows shown before Show all. */
const BESTS_SHOWN = 6;

type Scope = "run" | "all";
const SCOPES: readonly (readonly [Scope, string, string])[] = [
  ["run", "This run", "This run's battles, in the order it fought them, with its own clear beside the best"],
  ["all", "All battles", "Every battle you've cleared more than once, in any run"],
];
/** The switch, kept between visits. */
const SCOPE_KEY = "divine-pulse-personal-bests-scope";

/** The run on screen as the Runs list has it (its route and last main-story chapter), for the next chapter's target. */
function useRunSummary(runId: string | null, version: unknown): RunSummary | null {
  const [run, setRun] = useState<RunSummary | null>(null);
  useEffect(() => {
    let live = true;
    if (!runId) { setRun(null); return; }
    api.runs().then((list) => { if (live) setRun(list.runs.find((x) => x.id === runId) ?? null); }, () => { if (live) setRun(null); });
    return () => { live = false; };
  }, [runId, version]);
  return run;
}

/**
 * History's Personal bests: each battle's fewest turns and fastest clear. Shown once a battle was cleared twice. This
 * run (the default) lists the run's own battles with its clear and a record mark; All battles, every run's.
 */
export function PersonalBestsSection({ version, runId }: { version: unknown; runId: string | null }) {
  const records = useBattleRecords(version);
  const run = useRunSummary(runId, version);
  const nav = useNav();
  const [kept, setScope] = useKept<Scope>(SCOPE_KEY, (raw) => readKeptOne(raw, SCOPES.map(([s]) => s), "run"));
  const scope: Scope = runId ? kept : "all";
  const bests = useMemo(() => (records ? personalBests(records).filter((b) => b.clears > 1) : []), [records]);
  const mine = useMemo<RunBest[]>(() => (records && runId ? runBests(records, runId) : []), [records, runId]);
  const next = useMemo(() => (run && records ? nextChapterClears(run, records, missionChapter) : null), [run, records]);
  const [all, setAll] = useState(false);
  if (!bests.length && !next) return null;
  const list: readonly (PersonalBest | RunBest)[] = scope === "run" ? mine : bests;
  // A long list would push Records and Characters far down the page: the first few, then Show all.
  const shown = all ? list : list.slice(0, BESTS_SHOWN);
  const open = (r: BattleSummary) => nav.go({ page: "battle", id: r.battle_id });
  const link = (r: BattleSummary, text: string) => (
    <button type="button" className="link-btn personal-best-link" onClick={() => open(r)} title={`Open it (${where(r)})`}>{text}</button>
  );
  const target = scope === "run" && next ? next.clears[0] : null;
  return (
    <Section title="Personal bests" icon={CONCEPT_ICON.star}
      right={runId ? <Segmented label="Personal bests for" size="mini" value={scope} options={SCOPES} onChange={(s) => { setScope(s); setAll(false); }} /> : undefined}>
      <p className="muted small personal-bests-note">
        {scope === "run"
          ? "This run's battles that you've cleared more than once, in the order it fought them, against your best in any run. Set-aside battles don't count."
          : "Across all your runs, for battles you've cleared more than once. Set-aside battles don't count."}
      </p>
      {target && next && (
        <p className="personal-bests-target">
          <Icon name={CONCEPT_ICON.turn} /> <span>
            Next: <b>{nameOf(target)}</b>. Your best: {link(target, turns(target.turn))}, {clock(target.seconds)}, in {target.run_name}
            <span className="muted small"> ({plural(next.clears.length, "clear")} in {plural(next.runs, "other run")})</span>
          </span>
        </p>
      )}
      {list.length ? (
        <div className="table-wrap">
          <table className="units personal-bests-table">
            <thead>
              <tr>
                <th className="left">Battle</th>
                {scope === "run" && <th className="left" title="This run's fewest turns, and its time">This run</th>}
                <th className="left">Fewest turns</th>
                <th className="left">Fastest</th>
                {scope === "all" && <th title="Clears recorded, and in how many runs">Clears</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.key}>
                  <td className="left"><b>{nameOf(b.latest)}</b></td>
                  {isRunBest(b) && (
                    <td className="left">
                      {link(b.mine, turns(b.mine.turn))} <span className="muted small">{clock(b.mine.seconds)}</span>
                      {b.record && <span className="personal-best-record" title="This run holds the fewest turns over all your runs"><Icon name={CONCEPT_ICON.star} /> Record</span>}
                    </td>
                  )}
                  <td className="left">{link(b.fewestTurns, turns(b.fewestTurns.turn))} <span className="muted small">{b.fewestTurns.run_name}</span></td>
                  <td className="left">{link(b.fastest, clock(b.fastest.seconds))} <span className="muted small">{b.fastest.run_name}</span></td>
                  {scope === "all" && <td className="num">{b.clears}{b.runs > 1 && <span className="muted small"> in {b.runs} runs</span>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">{scope === "run" ? "None of this run's battles has been cleared more than once yet." : "No battle has been cleared more than once yet."}</p>
      )}
      {list.length > BESTS_SHOWN && (
        <button type="button" className="btn small personal-bests-more" onClick={() => setAll((a) => !a)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </Section>
  );
}
