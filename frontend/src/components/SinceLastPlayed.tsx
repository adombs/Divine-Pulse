/**
 * Since you last played: a card on Home under the latest run with what its last play session did (sessionDigest.ts):
 * its battles, who levelled up, joined, changed class or mastered one. Dismiss hides it until the next session.
 */
import { useMemo, useState } from "react";
import type { Battle } from "../api";
import { CONCEPT_ICON } from "../icons/concepts";
import { keepChoice, readKeptName, storedRaw } from "../keptChoices";
import { useRunBattles } from "../runBattles";
import { runChronicle } from "./battle/runChronicle";
import { battleName } from "./battle/scenarios";
import { battleFacts, DIGEST_DISMISSED_KEY, sessionDigest } from "./battle/sessionDigest";
import { Icon } from "./Icon";
import "./since-last-played.css";

/** Lines of each kind shown before "and N more". */
const SHOWN = 3;

interface Props {
  runId: string;
  version: number;
  busy: boolean;
  /** Load the run and open a battle's recording, or History. */
  onOpen: (battle: Battle | null) => void;
}

const more = (n: number) => (n > SHOWN ? <li className="slp-more">and {n - SHOWN} more</li> : null);
const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

export function SinceLastPlayed({ runId, version, busy, onOpen }: Props) {
  const read = useRunBattles(runId, version);
  const battles = read.state === "ready" ? read.battles : null;
  const digest = useMemo(() => (battles ? sessionDigest(runChronicle(battles, [], battleName)) : null), [battles]);
  const [dismissed, setDismissed] = useState(() => readKeptName(storedRaw(DIGEST_DISMISSED_KEY)));
  if (!digest || digest.key === dismissed) return null;

  const dismiss = () => {
    keepChoice(DIGEST_DISMISSED_KEY, digest.key);
    setDismissed(digest.key);
  };
  const changes = [
    ...digest.levels.map((l) => `${l.name} went from level ${l.from} to ${l.to}`),
    ...(digest.joined.length ? [`${names(digest.joined)} joined`] : []),
    ...digest.classes.map((c) => `${c.name} went from ${c.from} to ${c.to}`),
    ...digest.mastered.map((m) => `${m.name} mastered ${names(m.classes)}`),
  ];
  const count = digest.battles.length;

  return (
    <section className="slp" aria-labelledby="slp-title">
      <header className="slp-head">
        <h2 id="slp-title">Since you last played</h2>
        <span className="slp-count">{count} {count === 1 ? "battle" : "battles"}</span>
        <button type="button" className="slp-dismiss" onClick={dismiss} aria-label="Dismiss until your next session">
          <Icon name={CONCEPT_ICON.close} /> Dismiss
        </button>
      </header>
      <ul className="slp-battles">
        {count > SHOWN && <li className="slp-more">{count - SHOWN} earlier, in History</li>}
        {digest.battles.slice(-SHOWN).map((b) => (
          <li key={b.battle.id}>
            <button type="button" className="slp-link" disabled={busy} onClick={() => onOpen(b.battle)}>{b.title}</button>
            <span className="slp-facts">{battleFacts(b)}</span>
          </li>
        ))}
      </ul>
      {changes.length > 0 && (
        <ul className="slp-changes">
          {changes.slice(0, SHOWN).map((line) => <li key={line}>{line}</li>)}
          {more(changes.length)}
        </ul>
      )}
      <button type="button" className="slp-link slp-history" disabled={busy} onClick={() => onOpen(null)}>
        <Icon name={CONCEPT_ICON.history} /> The whole run in History
      </button>
    </section>
  );
}
