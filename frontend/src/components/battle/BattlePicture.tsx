/**
 * Save a finished battle's result as a picture (the battle page's header, beside Copy Summary, and its card in History): a 1200×675 card with
 * the map as the battle ended, its name, turns, time and kills, who fell, the MVP and a few awards, and the run's name,
 * ready to post after a hard chapter. The window previews the card as it will be saved; Save picture… goes through the
 * desktop app's save dialog as the Chronicle's picture does, and Copy picture puts it on the clipboard where the
 * browser allows it. What the card says is worked out in resultPicture.ts.
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "./battle-picture.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Battle } from "../../api";
import { elementPng } from "../../exporting/snapshot";
import { safeFilename, saveFiles } from "../../exporting/save";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { closeUp } from "./closeUp";
import { boardNow, hasMap } from "./map";
import { isLost } from "./marks";
import { Minimap } from "./Minimap";
import { AWARDS, battleAwards } from "./moreStats";
import { people, type Item } from "./model";
import { battleName, KIND_LABEL } from "./scenarios";
import { PICTURE_H, PICTURE_W, pictureBlocker, pictureFacts, pictureFilename, pictureSummary, type PictureAward, type PictureFacts } from "./resultPicture";

interface Props {
  /** The battle as statistics count it (guests off the roster left out). */
  battle: Battle;
  items: Item[];
  seconds: number;
  runName?: string | null;
  part2: boolean;
}

/** Whether the clipboard takes pictures here. */
const canCopyPicture = () => typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;

export function BattlePictureButton(props: Props) {
  const [open, setOpen] = useState(false);
  const blocker = pictureBlocker(props.battle);
  return (
    <>
      <button type="button" className="btn small battle-picture-open" onClick={() => setOpen(true)} disabled={!!blocker} aria-label="Picture" title={blocker ?? "Save the battle's result as a picture to post"}>
        <Icon name={CONCEPT_ICON.camera} /> <span>Picture</span>
      </button>
      {open && <BattlePictureWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export function BattlePictureWindow({ battle, items, seconds, runName, part2, onClose }: Props & { onClose: () => void }) {
  const facts = useMemo(() => {
    const who = people(battle);
    const awards: PictureAward[] = battleAwards(battle, items).flatMap((a) => {
      const name = a.id ? who.get(a.id)?.name : null;
      const title = AWARDS.find((x) => x.key === a.key)?.title;
      return name && title ? [{ key: a.key, title, name, value: String(a.value) }] : [];
    });
    const name = battleName(battle);
    return pictureFacts({
      battle,
      title: name.title,
      kind: name.kind ? KIND_LABEL[name.kind] : null,
      place: name.place,
      run: runName,
      seconds,
      awards,
      fallen: battle.units.filter(isLost).map((u) => u.name),
    });
  }, [battle, items, seconds, runName]);
  const card = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "working" | "saved" | "copied" | "error">("idle");

  const picture = async () => {
    if (!card.current) throw new Error("No card");
    return elementPng(card.current, 1);
  };
  const save = async () => {
    setState("working");
    try {
      const saved = await saveFiles("png", [{ name: safeFilename(pictureFilename(facts.title, runName)).replace(/(\.png)?$/i, ".png"), blob: await picture() }]);
      setState(saved ? "saved" : "idle");
    } catch {
      setState("error");
    }
  };
  const copy = async () => {
    setState("working");
    try {
      const blob = await picture();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setState("copied");
    } catch {
      setState("error");
    }
  };

  return (
    <Modal
      open
      onClose={() => { if (state !== "working") onClose(); }}
      title="Battle picture"
      icon={<Icon name={CONCEPT_ICON.camera} />}
      wide
      className="battle-picture-window"
      actions={
        <span className="battle-picture-actions">
          {state === "error" && <span className="field-hint error" role="alert">The picture couldn't be made.</span>}
          {state === "saved" && <span className="field-hint" role="status">Saved</span>}
          {state === "copied" && <span className="field-hint" role="status">Copied</span>}
          {canCopyPicture() && (
            <button type="button" className="btn small" onClick={() => void copy()} disabled={state === "working"}>
              Copy picture
            </button>
          )}
          <button type="button" className="btn small primary" onClick={() => void save()} disabled={state === "working"}>
            <Icon name={CONCEPT_ICON.share} /> {state === "working" ? "Making the picture…" : "Save picture…"}
          </button>
        </span>
      }
    >
      <ScaledCard>
        <PictureCard ref={card} battle={battle} facts={facts} part2={part2} />
      </ScaledCard>
      <p className="muted small">{PICTURE_W} × {PICTURE_H}, the size Discord and forums show whole.</p>
    </Modal>
  );
}

/** The card at its real size, scaled down to the window's width. */
function ScaledCard({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.6);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setK(Math.min(1, el.clientWidth / PICTURE_W));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <div className="battle-picture-preview" ref={box} style={{ height: PICTURE_H * k }}>
      <div style={{ width: PICTURE_W, height: PICTURE_H, transform: `scale(${k})`, transformOrigin: "0 0" }}>{children}</div>
    </div>
  );
}

function PictureCard({ ref, battle, facts: f, part2 }: { ref: React.Ref<HTMLDivElement>; battle: Battle; facts: PictureFacts; part2: boolean }) {
  const board = useMemo(() => (hasMap(battle) ? boardNow(battle) : null), [battle]);
  const zoom = useMemo(() => (board ? closeUp(board) : null), [board]);
  // The card's height is fixed: with a long title, place or list of the fallen, the last awards make room, so the
  // run and date at the bottom are never cut off.
  const side = useRef<HTMLDivElement>(null);
  const [awards, setAwards] = useState(f.awards.length);
  useLayoutEffect(() => {
    const fit = () => { const el = side.current; if (el && awards > 0 && el.scrollHeight > el.clientHeight) setAwards(awards - 1); };
    fit();
    // Again once the card's fonts are in: they can wrap a line more than the stand-ins did.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [awards, f]);
  return (
    <div className="battle-picture" ref={ref} role="img" aria-label={pictureSummary(f)} style={{ width: PICTURE_W, height: PICTURE_H }}>
      <div className="bpic-map" aria-hidden inert>
        {board ? <Minimap board={board} size="compact" part2={part2} label="" zoom={zoom} /> : <div className="bpic-blank">No map was read for this battle</div>}
      </div>
      <div className="bpic-side" ref={side} aria-hidden>
        <div className="bpic-head">
          {f.where && <p className="bpic-where">{f.where}</p>}
          <h2 className="bpic-title">{f.title}</h2>
          <p className="bpic-falls">{f.falls}</p>
        </div>
        <dl className="bpic-stats">
          {f.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
        {f.mvp && (
          <div className="bpic-mvp">
            <span className="bpic-award-title">MVP</span>
            <span className="bpic-mvp-name">{f.mvp.name}</span>
          </div>
        )}
        {awards > 0 && (
          <ul className="bpic-awards">
            {f.awards.slice(0, awards).map((a) => (
              <li key={a.key}>
                <span className="bpic-award-title">{a.title}</span>
                <span className="bpic-award-name">{a.name}</span>
                <span className="bpic-award-value">{a.value}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="bpic-foot">
          <span>{[f.run, f.date].filter(Boolean).join(" · ")}</span>
          <span className="bpic-brand">Divine Pulse</span>
        </div>
      </div>
    </div>
  );
}
