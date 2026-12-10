/**
 * History's Chronicle window: the run's story on one scrolling page, battle by battle in the order they were fought,
 * with what happened to the army between and during them (runChronicle.ts). A battle's name opens its recording.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battle-kinds.css";
import "./run-chronicle.css";
import { useMemo, useState } from "react";
import type { Battle, Unit } from "../../api";
import { clock, plural } from "../../format";
import { Icon, type IconName } from "../Icon";
import { Modal } from "../Modal";
import { BattleFacts, BattleKindChip } from "./BattleList";
import { battleName } from "./scenarios";
import { chronicleTotals, happeningText, runChronicle, type Happening } from "./runChronicle";

const ICON: Record<Happening["kind"], IconName> = {
  army: CONCEPT_ICON.start,
  joined: CONCEPT_ICON.joined,
  class: CONCEPT_ICON.classes,
  mastered: CONCEPT_ICON.mastery,
  milestone: CONCEPT_ICON.levelUp,
  fell: CONCEPT_ICON.dead,
};

interface Props {
  /** The run's finished battles (null while they load). */
  battles: Battle[] | null;
  units: Unit[];
  onOpen: (battle: Battle) => void;
}

export function ChronicleButton({ battles, units, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const any = !!battles?.some((b) => b.ended_at && !b.active);
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} disabled={!any} title={any ? "The run's story, battle by battle" : "Record a battle first"}>
        <Icon name={CONCEPT_ICON.history} /> Chronicle
      </button>
      {open && battles && <ChronicleWindow battles={battles} units={units} onOpen={(b) => { setOpen(false); onOpen(b); }} onClose={() => setOpen(false)} />}
    </>
  );
}

function Happenings({ list, className }: { list: Happening[]; className: string }) {
  if (!list.length) return null;
  return (
    <ul className={`chronicle-happenings ${className}`}>
      {list.map((h, i) => (
        <li key={i} className={`chronicle-${h.kind}`}>
          <Icon name={ICON[h.kind]} /> {happeningText(h)}
        </li>
      ))}
    </ul>
  );
}

function ChronicleWindow({ battles, units, onOpen, onClose }: Props & { battles: Battle[]; onClose: () => void }) {
  const entries = useMemo(() => runChronicle(battles, units, battleName), [battles, units]);
  const totals = chronicleTotals(entries);
  return (
    <Modal open onClose={onClose} title="Run chronicle" icon={<Icon name={CONCEPT_ICON.history} />} wide className="run-chronicle">
      <p className="chronicle-totals">
        {plural(totals.battles, "battle")} · {clock(totals.seconds)} in battle · {totals.fallen ? `${plural(totals.fallen, "unit")} fell` : "no one fell"}
        {totals.divinePulses > 0 && ` · ${plural(totals.divinePulses, "Divine Pulse")}`}
      </p>
      <ol className="chronicle">
        {entries.map((e, i) => (
          <li key={e.battle.id} className="chronicle-entry">
            <Happenings list={e.before} className="before" />
            <article className={`chronicle-card battle-kind-${battleName(e.battle).kind ?? "unknown"}`}>
              <header>
                <span className="chronicle-number" aria-hidden>{i + 1}</span>
                <button type="button" className="link-btn chronicle-title" onClick={() => onOpen(e.battle)} title="Open this battle's recording">{e.title}</button>
                <BattleKindChip battle={e.battle} />
              </header>
              <p className="chronicle-facts"><BattleFacts battle={e.battle} /></p>
              <Happenings list={e.during} className="during" />
            </article>
          </li>
        ))}
      </ol>
      <p className="muted small">Class changes and masteries made at the monastery show at the next battle that records them.</p>
    </Modal>
  );
}
