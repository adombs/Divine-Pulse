/**
 * History's Chronicle window: the run's story on one scrolling page, battle by battle in the order they were fought,
 * with what happened to the army between and during them (runChronicle.ts). A battle's name opens its recording.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battle-kinds.css";
import "./run-chronicle.css";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type Battle, type Unit } from "../../api";
import { elementPng, pictureSize } from "../../exporting/snapshot";
import { safeFilename, saveFiles } from "../../exporting/save";
import { clock, plural } from "../../format";
import { Icon, type IconName } from "../Icon";
import { CharNameLink, ClassLink, UnitLink } from "../Links";
import { Modal } from "../Modal";
import { BattleFacts, BattleKindChip } from "./BattleList";
import { TagChips } from "../RunTags";
import { battleName } from "./scenarios";
import { chronicleScale, chronicleTotals, fallsText, runChronicle, type Happening } from "./runChronicle";

const ICON: Record<Happening["kind"], IconName> = {
  army: CONCEPT_ICON.start,
  joined: CONCEPT_ICON.joined,
  class: CONCEPT_ICON.classes,
  mastered: CONCEPT_ICON.star,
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
        <Icon name={CONCEPT_ICON.chronicle} /> Chronicle
      </button>
      {open && battles && <ChronicleWindow battles={battles} units={units} onOpen={(b) => { setOpen(false); onOpen(b); }} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Names joined as happeningText joins them: "A", "A and B", "A, B and C". */
function joined(names: string[], link: (name: string) => ReactNode): ReactNode {
  return names.map((n, i) => <Fragment key={i}>{i === 0 ? "" : i === names.length - 1 ? " and " : ", "}{link(n)}</Fragment>);
}

/**
 * A happening in the words of happeningText, with its units opening on the Roster, its classes and the foe who struck
 * a unit down in the Archive. `unit` links a unit of the run by name (plain text for anyone else).
 */
export function HappeningLine({ happening: h, unit }: { happening: Happening; unit: (name: string) => ReactNode }) {
  switch (h.kind) {
    case "army":
      return <>The army: {joined(h.names, unit)}</>;
    case "joined":
      return <>{joined(h.names, unit)} joined</>;
    case "class":
      return <>{unit(h.name)} went from <ClassLink name={h.from} /> to <ClassLink name={h.to} /></>;
    case "mastered":
      return <>{unit(h.name)} mastered {joined(h.classes, (c) => <ClassLink name={c} />)}</>;
    case "milestone":
      return <>{unit(h.name)} is the first to reach level {h.level}</>;
    case "fell":
      return <>{unit(h.name)} fell{h.turn !== null ? ` on turn ${h.turn}` : ""}{h.by ? <>, to <CharNameLink name={h.by} /></> : ""}{h.lost ? ", lost for good" : ", and came back"}</>;
  }
}

function Happenings({ list, className, unit }: { list: Happening[]; className: string; unit: (name: string) => ReactNode }) {
  if (!list.length) return null;
  return (
    <ul className={`chronicle-happenings ${className}`}>
      {list.map((h, i) => (
        <li key={i} className={`chronicle-${h.kind}${h.kind === "fell" && !h.lost ? " came-back" : ""}`}>
          <Icon name={h.kind === "fell" && !h.lost ? CONCEPT_ICON.fell : ICON[h.kind]} /> <span><HappeningLine happening={h} unit={unit} /></span>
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
  const [runTags, setRunTags] = useState<string[]>([]);
  const [saving, setSaving] = useState<"idle" | "working" | "error">("idle");
  const [savedTo, setSavedTo] = useState<string[] | null>(null);
  const runId = battles[0]?.run_id ?? "";
  const unit = useMemo(() => {
    const byName = new Map(units.map((u) => [u.name, u.key] as const));
    return (name: string): ReactNode => {
      const key = byName.get(name);
      return key ? <UnitLink unitKey={key} name={name} before={onClose} /> : name;
    };
  }, [units, onClose]);
  useEffect(() => {
    let live = true;
    api.runs().then((r) => {
      if (!live) return;
      const run = r.runs.find((x) => x.id === runId);
      setRunName(run?.name ?? "");
      setRunTags(run?.tags ?? []);
    }, () => {});
    return () => { live = false; };
  }, [runId]);

  const saveImage = async () => {
    if (!sheet.current) return;
    setSaving("working");
    setSavedTo(null);
    try {
      const [, height] = pictureSize(sheet.current);
      // The picture shows the links as plain text.
      sheet.current.classList.add("as-picture");
      const blob = await elementPng(sheet.current, chronicleScale(height)).finally(() => sheet.current?.classList.remove("as-picture"));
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
      title="Chronicle"
      icon={<Icon name={CONCEPT_ICON.chronicle} />}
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
        <TagChips tags={runTags} />
        <p className="chronicle-totals">
          {plural(totals.battles, "battle")} · {clock(totals.seconds)} in battle · {fallsText(totals.falls, totals.lost)}
          {totals.divinePulses > 0 && ` · ${plural(totals.divinePulses, "Divine Pulse")}`}
        </p>
        <ol className="chronicle">
          {entries.map((e, i) => (
            <li key={e.battle.id} className="chronicle-entry">
              <Happenings list={e.before} className="before" unit={unit} />
              <article className={`chronicle-card battle-kind-${battleName(e.battle).kind ?? "unknown"}`}>
                <header>
                  <span className="chronicle-number" aria-hidden>{i + 1}</span>
                  <button type="button" className="link-btn chronicle-title" onClick={() => onOpen(e.battle)} title="Open this battle's recording">{e.title}</button>
                  <BattleKindChip battle={e.battle} />
                  <time className="chronicle-date" dateTime={e.battle.started_at}>{new Date(e.battle.started_at).toLocaleDateString()}</time>
                </header>
                <p className="chronicle-facts"><BattleFacts battle={e.battle} /></p>
                {e.battle.note && <p className="battle-note-text chronicle-note">{e.battle.note}</p>}
                <Happenings list={e.during} className="during" unit={unit} />
              </article>
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}
