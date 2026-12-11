/**
 * History's Chronicle window: the run's story on one scrolling page, battle by battle in the order they were fought,
 * with what happened to the army between and during them (runChronicle.ts). A battle's name opens its recording.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battle-kinds.css";
import "./run-chronicle.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Battle, type Unit } from "../../api";
import { elementPng, pictureSize } from "../../exporting/snapshot";
import { safeFilename, saveFiles } from "../../exporting/save";
import { clock, plural } from "../../format";
import { Icon, type IconName } from "../Icon";
import { Modal } from "../Modal";
import { BattleFacts, BattleKindChip } from "./BattleList";
import { battleName } from "./scenarios";
import { chronicleScale, chronicleTotals, happeningText, runChronicle, type Happening } from "./runChronicle";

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
  const sheet = useRef<HTMLDivElement>(null);
  const [runName, setRunName] = useState("");
  const [saving, setSaving] = useState<"idle" | "working" | "error">("idle");
  const [savedTo, setSavedTo] = useState<string[] | null>(null);
  const runId = battles[0]?.run_id ?? "";
  useEffect(() => {
    let live = true;
    api.runs().then((r) => { if (live) setRunName(r.runs.find((x) => x.id === runId)?.name ?? ""); }, () => {});
    return () => { live = false; };
  }, [runId]);

  const saveImage = async () => {
    if (!sheet.current) return;
    setSaving("working");
    setSavedTo(null);
    try {
      const [, height] = pictureSize(sheet.current);
      const blob = await elementPng(sheet.current, chronicleScale(height));
      const saved = await saveFiles("png", [{ name: `${safeFilename(runName || "Run")} chronicle.png`, blob }]);
      setSavedTo(saved);
      setSaving("idle");
    } catch {
      setSaving("error");
    }
  };

  return (
    <Modal
      open
      onClose={() => { if (saving !== "working") onClose(); }}
      title="Run chronicle"
      icon={<Icon name={CONCEPT_ICON.history} />}
      wide
      className="run-chronicle"
      actions={
        <span className="chronicle-save">
          {saving === "error" && <span className="field-hint error" role="alert">The image couldn't be made.</span>}
          {savedTo && <span className="field-hint" role="status">Saved</span>}
          <button type="button" className="btn small" onClick={() => void saveImage()} disabled={saving === "working" || !entries.length}>
            <Icon name={CONCEPT_ICON.share} /> {saving === "working" ? "Making the image…" : "Save image…"}
          </button>
        </span>
      }
    >
      <div className="chronicle-sheet" ref={sheet}>
        {runName && <h2 className="chronicle-run">{runName}</h2>}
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
      </div>
    </Modal>
  );
}
