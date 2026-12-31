/** Compare runs' two ways out of the app (#642): the comparison as a picture to post, and as a Markdown table. */
import "./comparison-picture.css";
import { useEffect, useRef, useState } from "react";
import type { RunSummary } from "../../api";
import { elementPng } from "../../exporting/snapshot";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { PictureActions, PicturePreview, usePicture } from "../PictureActions";
import { TOTAL_ROWS, comparisonText, showFigure } from "./comparisonTable";
import { FIGURES, type Comparison } from "./runComparison";

const PICTURE_W = 1200;

interface Props { runs: RunSummary[]; comparison: Comparison }

export function ComparisonShare(props: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(comparisonText(props.runs.map((r) => r.name), props.comparison));
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("idle"), 2000);
  };
  return (
    <span className="comparison-share">
      <button type="button" className="btn small" onClick={() => void copy()} title="The comparison as a Markdown table, for a forum post">
        <span aria-live="polite">{copied === "copied" ? "Copied" : copied === "failed" ? "Couldn't copy" : "Copy as text"}</span>
      </button>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="Save the comparison as a picture to post">
        <Icon name={CONCEPT_ICON.camera} /> Picture
      </button>
      {open && <ComparisonPictureWindow {...props} onClose={() => setOpen(false)} />}
    </span>
  );
}

function ComparisonPictureWindow({ runs, comparison, onClose }: Props & { onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const picture = usePicture(async () => {
    if (!card.current) throw new Error("No card");
    return elementPng(card.current, 1);
  }, `${runs.map((r) => r.name).join(" vs ")} comparison`);
  return (
    <Modal open wide onClose={() => { if (!picture.working) onClose(); }} title="Comparison picture" icon={<Icon name={CONCEPT_ICON.camera} />} actions={<PictureActions picture={picture} />}>
      <PicturePreview width={PICTURE_W}>
        <div className="comparison-picture" ref={card} style={{ width: PICTURE_W }}><ComparisonTable runs={runs} comparison={comparison} /></div>
      </PicturePreview>
    </Modal>
  );
}

function ComparisonTable({ runs, comparison: { totals, top, chapters } }: Props) {
  const span = FIGURES.length;
  return (
    <>
      <table>
        <colgroup><col className="cpic-label" />{runs.flatMap((r) => FIGURES.map((f) => <col key={`${r.id}-${f.key}`} />))}</colgroup>
        <thead><tr><th />{runs.map((r) => <th key={r.id} colSpan={span} className="cpic-run">{r.name}</th>)}</tr></thead>
        <tbody>
          {TOTAL_ROWS.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{totals.map((t, i) => <td key={runs[i].id} colSpan={span} className="cpic-start">{row.value(t)}</td>)}</tr>)}
          <tr><th scope="row">Top units by score</th>{top.map((units, i) => (
            <td key={runs[i].id} colSpan={span} className="cpic-start">{units.length ? units.map((u) => <span key={u.key} className="cpic-unit"><span>{u.name}</span><b>{u.score}</b></span>) : "—"}</td>
          ))}</tr>
        </tbody>
        {chapters.length > 0 && (
          <tbody>
            <tr className="cpic-figures"><th scope="col">Chapter by chapter</th>{runs.flatMap((r) => FIGURES.map((f, k) => <th scope="col" key={`${r.id}-${f.key}`} className={k ? undefined : "cpic-start"}>{f.label}</th>))}</tr>
            {chapters.map((c) => (
              <tr key={c.key}><th scope="row">{c.title}</th>
                {c.cells.flatMap((cell, i) => FIGURES.map(({ key }, k) => (
                  <td key={`${runs[i].id}-${key}`} className={[k ? "" : "cpic-start", cell ? "" : "cpic-none", c.best[key][i] ? "cpic-best" : ""].filter(Boolean).join(" ") || undefined}>{cell ? showFigure(key, cell[key]) : "—"}</td>
                )))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
      <p className="cpic-foot"><span>{chapters.length > 0 && <><b className="cpic-key">★</b> the best of these runs</>}</span><span className="cpic-brand">Divine Pulse</span></p>
    </>
  );
}
