/**
 * Personal bests across every run (battleRecords.ts): the Battle page's chip saying how this clear stands against the
 * player's other clears ("Fewest turns", "Best: 6 turns, 14:05"), and History's Personal bests section, each battle's fewest
 * turns and fastest clear with links to those battles.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./personal-bests.css";
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type BattleSummary } from "../../api";
import { clearStanding, personalBests } from "../../battleRecords";
import { clock, plural } from "../../format";
import { useNav } from "../../nav";
import { Section, StatusChip } from "../layout";
import { battleName } from "./scenarios";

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

/** Rows shown before Show all. */
const BESTS_SHOWN = 6;

/** History's Personal bests: each battle's fewest turns and fastest clear over every run. Shown once a battle was cleared twice. */
export function PersonalBestsSection({ version }: { version: unknown }) {
  const records = useBattleRecords(version);
  const nav = useNav();
  const bests = useMemo(() => (records ? personalBests(records).filter((b) => b.clears > 1) : []), [records]);
  const [all, setAll] = useState(false);
  if (!bests.length) return null;
  // A long list would push Records and Characters far down the page: the first few, then Show all.
  const shown = all ? bests : bests.slice(0, BESTS_SHOWN);
  const open = (r: BattleSummary) => nav.go({ page: "battle", id: r.battle_id });
  const link = (r: BattleSummary, text: string) => (
    <button type="button" className="link-btn personal-best-link" onClick={() => open(r)} title={`Open it (${where(r)})`}>{text}</button>
  );
  return (
    <Section title="Personal bests" icon={CONCEPT_ICON.star}>
      <p className="muted small personal-bests-note">Across all your runs, for battles you've cleared more than once. Set-aside battles don't count.</p>
      <div className="table-wrap">
        <table className="units personal-bests-table">
          <thead>
            <tr>
              <th className="left">Battle</th>
              <th className="left">Fewest turns</th>
              <th className="left">Fastest</th>
              <th title="Clears recorded, and in how many runs">Clears</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.key}>
                <td className="left"><b>{nameOf(b.latest)}</b></td>
                <td className="left">{link(b.fewestTurns, turns(b.fewestTurns.turn))} <span className="muted small">{b.fewestTurns.run_name}</span></td>
                <td className="left">{link(b.fastest, clock(b.fastest.seconds))} <span className="muted small">{b.fastest.run_name}</span></td>
                <td className="num">{b.clears}{b.runs > 1 && <span className="muted small"> in {b.runs} runs</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bests.length > BESTS_SHOWN && (
        <button type="button" className="btn small personal-bests-more" onClick={() => setAll((a) => !a)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${bests.length}`}
        </button>
      )}
    </Section>
  );
}
