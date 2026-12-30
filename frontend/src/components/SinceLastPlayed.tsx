/**
 * Since you last played: a line at the foot of Home's menu with what the latest run's last play session did
 * (sessionDigest.ts), opening a window with its battles, levels, recruits, class changes and masteries. It sits under
 * the menu, so it never moves it. Dismiss hides it until the next session.
 */
import { useMemo, useState } from "react";
import type { Battle } from "../api";
import { CONCEPT_ICON } from "../icons/concepts";
import { keepChoice, readKeptName, storedRaw } from "../keptChoices";
import { useRunBattles } from "../runBattles";
import { runChronicle } from "./battle/runChronicle";
import { battleName } from "./battle/scenarios";
import { battleFacts, DIGEST_DISMISSED_KEY, digestSummary, sessionDigest } from "./battle/sessionDigest";
import { Icon } from "./Icon";
import { Section } from "./layout";
import { Modal } from "./Modal";
import "./since-last-played.css";

interface Props {
  runId: string;
  version: number;
  busy: boolean;
  /** Load the run and open a battle's recording, or History. */
  onOpen: (battle: Battle | null) => void;
}

const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

export function SinceLastPlayed({ runId, version, busy, onOpen }: Props) {
  const read = useRunBattles(runId, version);
  const battles = read.state === "ready" ? read.battles : null;
  const digest = useMemo(() => (battles ? sessionDigest(runChronicle(battles, [], battleName)) : null), [battles]);
  const [dismissed, setDismissed] = useState(() => readKeptName(storedRaw(DIGEST_DISMISSED_KEY)));
  const [reading, setReading] = useState(false);
  if (!digest || digest.key === dismissed) return null;

  const dismiss = () => {
    keepChoice(DIGEST_DISMISSED_KEY, digest.key);
    setDismissed(digest.key);
  };
  const open = (battle: Battle | null) => {
    setReading(false);
    onOpen(battle);
  };
  const changes = [
    ...digest.joined.map((name) => [name, "Joined"]),
    ...digest.classes.map((c) => [c.name, `${c.from} → ${c.to}`]),
    ...digest.mastered.map((m) => [m.name, `Mastered ${names(m.classes)}`]),
  ];

  return (
    <section className="slp" aria-label="Since you last played">
      <button type="button" className="slp-open" aria-haspopup="dialog" onClick={() => setReading(true)}>
        <b>Since you last played</b>
        <span>{digestSummary(digest)}</span>
        <Icon name={CONCEPT_ICON.go} />
      </button>
      <button type="button" className="slp-dismiss" onClick={dismiss} title="Dismiss until your next session" aria-label="Dismiss until your next session">
        <Icon name={CONCEPT_ICON.close} />
      </button>
      <Modal
        open={reading}
        onClose={() => setReading(false)}
        title="Since you last played"
        icon={<Icon name={CONCEPT_ICON.history} />}
        className="slp-window"
      >
        <Section title="Battles" right={<button type="button" className="btn small" disabled={busy} onClick={() => open(null)}><Icon name={CONCEPT_ICON.history} /> History</button>}>
          <ul className="slp-rows">
            {digest.battles.map((b) => (
              <li key={b.battle.id}>
                <button type="button" className="link-btn" disabled={busy} onClick={() => open(b.battle)}>{b.title}</button>
                <span>{battleFacts(b)}</span>
              </li>
            ))}
          </ul>
        </Section>
        {digest.levels.length > 0 && (
          <Section title="Levels">
            <ul className="slp-rows slp-levels">
              {digest.levels.map((l, i) => <li key={i}><b>{l.name}</b><span>{l.from} → {l.to}</span></li>)}
            </ul>
          </Section>
        )}
        {changes.length > 0 && (
          <Section title="Army">
            <ul className="slp-rows">
              {changes.map(([name, what], i) => <li key={i}><b>{name}</b><span>{what}</span></li>)}
            </ul>
          </Section>
        )}
      </Modal>
    </section>
  );
}
