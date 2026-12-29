/**
 * Personal bests across every run (battleRecords.ts): the Battle page's chip saying how this clear stands against the
 * player's other clears ("Fewest turns", "Best: 6 turns, 14:05"), and History's Personal Bests tab, each battle's fewest turns and
 * fastest clear with links to those battles.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./personal-bests.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Battle, type BattleSummary, type RunSummary } from "../../api";
import { clearStanding, personalBests, runBests, type PersonalBest, type RunBest } from "../../battleRecords";
import { nextChapterClears } from "../../nextChapter";
import { readKeptName, readKeptOne, useKept } from "../../keptChoices";
import { runsWithTag, tagsInUse } from "../../runTags";
import { Icon } from "../Icon";
import { Segmented } from "../ui";
import { clock, plural } from "../../format";
import { useNav } from "../../nav";
import { EmptyState, StatusChip } from "../layout";
import { battleName, missionChapter } from "./scenarios";

/** The clears as last read, shown at once while they're read again (every run's battles take a moment). */
let lastRead: BattleSummary[] | null = null;

/** Every run's clears, read again when `version` changes (a battle ended or was removed). Null until read. */
function useBattleRecords(version: unknown): BattleSummary[] | "error" | null {
  const [records, setRecords] = useState<BattleSummary[] | "error" | null>(lastRead);
  useEffect(() => {
    let live = true;
    api.battleRecords().then((r) => { lastRead = r; if (live) setRecords(r); }, () => { if (live) setRecords((was) => was ?? "error"); });
    return () => { live = false; };
  }, [version]);
  return records;
}

const turns = (n: number) => plural(n, "turn");
const where = (r: BattleSummary) => `${r.run_name}, ${new Date(r.started_at).toLocaleDateString()}`;

/** How this clear stands against the player's others of the same battle; nothing for a first clear. */
export function PersonalBestChip({ battle }: { battle: Battle }) {
  const records = useBattleRecords(`${battle.id}:${battle.active}`);
  const standing = useMemo(() => (Array.isArray(records) ? clearStanding(records, battle) : null), [records, battle]);
  if (!standing?.bestTurns || !standing.bestTime) return null;
  const best = `Best of your other clears: ${turns(standing.bestTurns.turn)} (${where(standing.bestTurns)}); fastest ${clock(standing.bestTime.seconds)} (${where(standing.bestTime)})`;
  // A battle still being fought hasn't beaten anything yet: it shows the clear to beat.
  if (!battle.active && (standing.recordTurns || standing.recordTime)) {
    const what = standing.recordTurns && standing.recordTime ? "Fewest turns and fastest clear" : standing.recordTurns ? "Fewest turns" : "Fastest clear";
    return <StatusChip tone="good" title={best}>{what}</StatusChip>;
  }
  return <StatusChip title={best}>Best: {turns(standing.bestTurns.turn)}, {clock(standing.bestTime.seconds)}</StatusChip>;
}

/** A clear as the Battle page names it. */
const nameOf = (r: BattleSummary) => battleName({ scenario: r.scenario, quest: r.quest, map_name: r.map_name, route: r.route, units: [] } as unknown as Battle).title;

/** A row of This run, with the run's own clear. */
const isRunBest = (b: PersonalBest | RunBest): b is RunBest => "mine" in b;

type Scope = "run" | "all";
const SCOPES: readonly (readonly [Scope, string, string])[] = [
  ["run", "This Run", "This run's battles beside your best in any run"],
  ["all", "All Runs", "Every battle you've cleared more than once"],
];
/** The switch, kept between visits. */
const SCOPE_KEY = "divine-pulse-personal-bests-scope";

/** The Runs list: the run on screen (its route and last main-story chapter, for the next chapter's target) and every
 * run's tags, for the Tag choice. */
function useRunList(version: unknown): RunSummary[] | null {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  useEffect(() => {
    let live = true;
    api.runs().then((list) => { if (live) setRuns(list.runs); }, () => { if (live) setRuns(null); });
    return () => { live = false; };
  }, [version]);
  return runs;
}

/** All Runs' Tag choice, kept between visits. */
const TAG_KEY = "divine-pulse-personal-bests-tag";

/**
 * History's Personal Bests tab: each battle's fewest turns and fastest clear. This Run (the default) lists the run's own
 * battles with its clear and a record mark, under the next chapter's best to beat; All Runs, every battle cleared more
 * than once, of every run or of those with a tag.
 */
export function PersonalBestsSection({ version, runId }: { version: unknown; runId: string | null }) {
  const records = useBattleRecords(version);
  const runs = useRunList(version);
  const run = useMemo(() => (runId ? runs?.find((x) => x.id === runId) ?? null : null), [runs, runId]);
  const tags = useMemo(() => tagsInUse(runs ?? []), [runs]);
  const [keptTag, setTag] = useKept(TAG_KEY, readKeptName);
  const tag = tags.find((t) => t.toLowerCase() === keptTag.toLowerCase()) ?? null;
  // All Runs with a tag chosen: only the clears of runs that carry it.
  const tagged = useMemo(() => (tag && runs ? new Set(runsWithTag(runs, tag).map((r) => r.id)) : null), [tag, runs]);
  const nav = useNav();
  const [kept, setScope] = useKept<Scope>(SCOPE_KEY, (raw) => readKeptOne(raw, SCOPES.map(([s]) => s), "run"));
  const scope: Scope = runId ? kept : "all";
  const bests = useMemo(
    () => (Array.isArray(records) ? personalBests(tagged ? records.filter((r) => tagged.has(r.run_id)) : records).filter((b) => b.clears > 1) : []),
    [records, tagged],
  );
  const mine = useMemo<RunBest[]>(() => (Array.isArray(records) && runId ? runBests(records, runId) : []), [records, runId]);
  const next = useMemo(() => (run && Array.isArray(records) ? nextChapterClears(run, records, missionChapter) : null), [run, records]);
  if (records === null) return <p className="muted" role="status">Loading personal bests…</p>;
  if (records === "error") return <p className="notice" role="alert">Personal bests could not be read. Open this tab again to retry.</p>;
  const list: readonly (PersonalBest | RunBest)[] = scope === "run" ? mine : bests;
  const open = (r: BattleSummary) => nav.go({ page: "battle", id: r.battle_id });
  const link = (r: BattleSummary, text: string) => (
    <button type="button" className="link-btn personal-best-link" onClick={() => open(r)} title={`Open this battle (${where(r)})`}>{text}</button>
  );
  const target = scope === "run" && next ? next.clears[0] : null;
  return (
    <>
      <div className="toolbar">
        {runId && <Segmented label="Personal bests for" value={scope} options={SCOPES} onChange={setScope} />}
        {scope === "all" && tags.length > 0 && (
          <select className="personal-bests-tag" aria-label="Only runs with this tag" value={tag ?? ""} onChange={(e) => setTag(e.target.value)}>
            <option value="">Any tag</option>
            {tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
      </div>
      {target && (
        <p className="personal-bests-target">
          <Icon name={CONCEPT_ICON.target} />
          <span className="rh-label">Next chapter</span>
          <b>{nameOf(target)}</b>
          <span>Best: {link(target, turns(target.turn))} in {clock(target.seconds)} <span className="muted">{target.run_name}</span></span>
        </p>
      )}
      {list.length ? (
        <div className="table-wrap">
          <table className="units personal-bests-table">
            <thead>
              <tr>
                <th className="left">Battle</th>
                {scope === "run" && <th className="left">This run</th>}
                <th className="left">Fewest turns</th>
                <th className="left">Fastest</th>
                <th>Clears</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.key}>
                  <td className="left personal-best-name">
                    {nameOf(b.latest)}
                    {isRunBest(b) && b.record && <span className="personal-best-record" title="This run holds the fewest turns of all your runs">Record</span>}
                  </td>
                  {isRunBest(b) && <td className="left"><Best value={link(b.mine, turns(b.mine.turn))} note={clock(b.mine.seconds)} /></td>}
                  <td className="left"><Best value={link(b.fewestTurns, turns(b.fewestTurns.turn))} note={b.fewestTurns.run_name} /></td>
                  <td className="left"><Best value={link(b.fastest, clock(b.fastest.seconds))} note={b.fastest.run_name} /></td>
                  <td className="num">{b.clears}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No personal bests yet">
          {scope === "run" ? "A battle of this run shows here once you've cleared it twice, in any run." : "A battle shows here once you've cleared it twice."}
        </EmptyState>
      )}
    </>
  );
}

/** A best, with whose it is (or its time) under it. */
function Best({ value, note }: { value: ReactNode; note: string }) {
  return <span className="personal-best">{value}<span className="personal-best-note">{note}</span></span>;
}
