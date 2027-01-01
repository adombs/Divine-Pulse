/**
 * A run's recap (History, beside the Chronicle, which offers it once the story is won): the whole run on one
 * 1200 × 675 card to post, with how far it got, its numbers, the MVP, the hardest battle, who was lost, the team and
 * the run's rules. What it says is worked out in runRecap.ts.
 */
import "./recap-picture.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Battle, type Unit } from "../../api";
import { elementPng } from "../../exporting/snapshot";
import { CONCEPT_ICON } from "../../icons/concepts";
import { SpriteFigure } from "../character/CharacterFace";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { PictureActions, PicturePreview, usePicture } from "../PictureActions";
import { useRunRules } from "../Ruleset";
import { RECAP_H, RECAP_W, recapFilename, recapSummary, runRecap, type RecapFacts } from "./runRecap";

interface Props {
  /** The run's battles as statistics count them (null while they load). */
  battles: Battle[] | null;
  units: Unit[];
  runId: string | null;
  runName?: string;
  route?: string | null;
}

export function RecapButton(props: Props) {
  const [open, setOpen] = useState(false);
  const any = !!props.battles?.some((b) => b.ended_at && !b.active);
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} disabled={!any} title={any ? "The whole run on one picture to post" : "Record a battle first"}>
        <Icon name={CONCEPT_ICON.camera} /> Recap
      </button>
      {open && props.battles && <RecapWindow {...props} battles={props.battles} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RecapWindow({ battles, units, runId, runName, route, onClose }: Props & { battles: Battle[]; onClose: () => void }) {
  const [tags, setTags] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.runs().then((r) => { if (live) setTags(r.runs.find((x) => x.id === runId)?.tags ?? []); }, () => { /* no tags */ });
    return () => { live = false; };
  }, [runId]);
  const ruled = useRunRules(runId, 0, battles, units, route);
  const facts = useMemo(() => runRecap({ name: runName, route, tags, battles, units, rules: ruled?.rules, checks: ruled?.checks }), [runName, route, tags, battles, units, ruled]);
  const card = useRef<HTMLDivElement>(null);
  const picture = usePicture(async () => {
    if (!card.current) throw new Error("No card");
    return elementPng(card.current, 1);
  }, recapFilename(runName));
  return (
    <Modal
      open
      onClose={() => { if (!picture.working) onClose(); }}
      title="Recap"
      icon={<Icon name={CONCEPT_ICON.camera} />}
      wide
      actions={<PictureActions picture={picture} />}
    >
      <PicturePreview width={RECAP_W}>
        <RecapCard ref={card} facts={facts} />
      </PicturePreview>
      <p className="muted small">{RECAP_W} × {RECAP_H}, the size Discord and forums show whole.</p>
    </Modal>
  );
}

function RecapCard({ ref, facts: f }: { ref: React.Ref<HTMLDivElement>; facts: RecapFacts }) {
  return (
    <div className="recap-picture" ref={ref} role="img" aria-label={recapSummary(f)} style={{ width: RECAP_W, height: RECAP_H }}>
      <header className="rpic-head" aria-hidden>
        <div className="rpic-title">
          <h2>{f.name}</h2>
          {(f.route || f.tags.length > 0) && <p>{[f.route, ...f.tags].filter(Boolean).join(" · ")}</p>}
        </div>
        {f.progress && (
          <div className={`rpic-progress${f.done ? " done" : ""}`}>
            <span>{f.done && <Icon name={CONCEPT_ICON.star} />} {f.progress}</span>
            {f.share !== null && <span className="rpic-meter"><span style={{ width: `${f.share * 100}%` }} /></span>}
          </div>
        )}
      </header>
      <dl className="rpic-stats" aria-hidden>
        {f.stats.map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
      </dl>
      <div className="rpic-body" aria-hidden>
        <div className="rpic-story">
          {f.mvp && <Fact label="MVP" value={f.mvp.name} note={f.mvp.note} className="rpic-mvp" />}
          {f.hardest && <Fact label={f.hardest.label} value={f.hardest.title} note={f.hardest.note} />}
          <Fact label="Lost for good" value={f.lost} />
        </div>
        <div className="rpic-side">
          <h3>{f.team.title}{f.team.more > 0 && <span> and {f.team.more} more</span>}</h3>
          <ul className="rpic-team">
            {f.team.units.map((u) => (
              <li key={u.key} className={u.lost ? "lost" : undefined}>
                <span className="rpic-sprite"><SpriteFigure sprite={u.sprite} size={40} /></span>
                <span className="rpic-unit"><b>{u.name}</b><span>{u.className}</span></span>
                <span className="rpic-level">{u.lost ? <Icon name={CONCEPT_ICON.dead} /> : `Lv ${u.level}`}</span>
              </li>
            ))}
          </ul>
          {f.rules.list.length > 0 && (
            <ul className="rpic-rules">
              {f.rules.list.map((r, i) => (
                <li key={i} className={r.kept === null ? undefined : r.kept ? "kept" : "broken"}>
                  {r.kept !== null && <Icon name={r.kept ? CONCEPT_ICON.done : CONCEPT_ICON.close} />} {r.name}
                </li>
              ))}
              {f.rules.more > 0 && <li>{f.rules.more} more</li>}
            </ul>
          )}
        </div>
      </div>
      <footer className="rpic-foot" aria-hidden><span>{f.dates}</span><span className="rpic-brand">Divine Pulse</span></footer>
    </div>
  );
}

function Fact({ label, value, note, className = "" }: { label: string; value: string; note?: string; className?: string }) {
  return <div className={`rpic-fact ${className}`}><span className="rpic-label">{label}</span><b>{value}</b>{note && <span className="rpic-note">{note}</span>}</div>;
}
