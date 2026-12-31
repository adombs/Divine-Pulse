/**
 * The foot of a window that shows a picture to share: Copy picture (where the clipboard takes pictures), Save picture…
 * through the desktop app's save dialog, and how it went. `usePicture` does the work, so the window can stay open
 * while it runs. Export Team and the ruleset, which have options beside their picture, use ExportActions instead.
 */
import "./picture-actions.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { canCopyPicture, copyPicture } from "../exporting/clipboard";
import { safeFilename, saveFiles } from "../exporting/save";
import { CONCEPT_ICON } from "../icons/concepts";
import { Icon } from "./Icon";

type State = "idle" | "working" | "saved" | "copied" | "save-failed" | "copy-failed";

export interface PictureControls {
  state: State;
  working: boolean;
  save: () => Promise<void>;
  copy: () => Promise<void>;
}

/** Saves and copies the picture `make` draws. `name` is its file name, with or without .png. */
export function usePicture(make: () => Promise<Blob>, name: string): PictureControls {
  const [state, setState] = useState<State>("idle");
  return {
    state,
    working: state === "working",
    save: async () => {
      setState("working");
      try {
        const file = safeFilename(name).replace(/(\.png)?$/i, ".png");
        setState((await saveFiles("png", [{ name: file, blob: await make() }])) ? "saved" : "idle");
      } catch {
        setState("save-failed");
      }
    },
    copy: async () => {
      setState("working");
      try {
        await copyPicture(make);
        setState("copied");
      } catch {
        setState("copy-failed");
      }
    },
  };
}

export function PictureActions({ picture, disabled }: { picture: PictureControls; disabled?: boolean }) {
  const { state, working, save, copy } = picture;
  return (
    <span className="picture-actions">
      {state === "save-failed" && <span className="field-hint error" role="alert">The picture couldn't be saved.</span>}
      {state === "copy-failed" && <span className="field-hint error" role="alert">The picture couldn't be copied. Save it instead.</span>}
      {state === "saved" && <span className="field-hint" role="status">Saved</span>}
      {state === "copied" && <span className="field-hint" role="status">Copied</span>}
      {canCopyPicture() && (
        <button type="button" className="btn small" onClick={() => void copy()} disabled={working || disabled}>
          Copy picture
        </button>
      )}
      <button type="button" className="btn small primary" onClick={() => void save()} disabled={working || disabled}>
        <Icon name={CONCEPT_ICON.share} /> {working ? "Making the picture…" : "Save picture…"}
      </button>
    </span>
  );
}

/** A picture laid out at its real size, `width` pixels wide, scaled down to fit the window. */
export function PicturePreview({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ k: 0.6, height: 0 });
  useEffect(() => {
    const el = box.current;
    const inner = card.current;
    if (!el || !inner) return;
    const measure = () => setFit({ k: Math.min(1, el.clientWidth / width), height: inner.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(inner);
    measure();
    return () => observer.disconnect();
  }, [width]);
  return (
    <div className="picture-preview" ref={box} style={{ height: fit.height * fit.k }}>
      <div ref={card} style={{ width, transform: `scale(${fit.k})`, transformOrigin: "0 0" }}>{children}</div>
    </div>
  );
}
