import { type FormEvent, useEffect, useState } from "react";
import { api, type RunSummary } from "../api";
import { featuresOf } from "../games";
import { cleanText, MAX_LEN, runNameError } from "../validation";
import { AboutSection } from "./settings/AboutSection";
import { GameFilesSection } from "./game-files/GameFilesSection";
import { Modal } from "./Modal";
import type { ToastState } from "./Toasts";
import { Toasts } from "./Toasts";
import "./game-files-gate.css";

interface Props {
  toasts: ToastState;
  runs: RunSummary[];
  /** Load a run of a game that needs no files. */
  onOpenRun: (id: string) => Promise<void>;
}

/** Fire Emblem Awakening needs no files: open one of its runs, or start one, from here. */
function AwakeningRuns({ toasts, runs, onOpenRun }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const error = name.trim() ? runNameError(name, runs) : null;
  const own = runs.filter((r) => !featuresOf(r).reference);
  const open = async (run: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      await onOpenRun(await run());
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't open the run", body: (err as Error).message });
      setBusy(false);
    }
  };
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !error) void open(async () => (await api.createRun(cleanText(name), undefined, "fea")).id);
  };
  return (
    <section className="game-files-gate-other">
      <h2>Playing Fire Emblem Awakening?</h2>
      <p className="muted">It needs no game files. Name a run, then open the game in Citra, Azahar, Lime3DS or another fork.</p>
      {own.length > 0 && (
        <div className="game-files-gate-runs">
          {own.map((r) => <button key={r.id} type="button" className="btn" disabled={busy} onClick={() => void open(async () => r.id)}>{r.name}</button>)}
        </div>
      )}
      <form className="game-files-gate-new" onSubmit={start}>
        <input value={name} maxLength={MAX_LEN.runName} placeholder="New Awakening run" aria-label="New Awakening run" aria-invalid={!!error} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary" disabled={busy || !name.trim() || !!error}>Start</button>
      </form>
      {error && <p className="field-hint error" role="status">{error}</p>}
    </section>
  );
}

export function GameFilesGate({ toasts, runs, onOpenRun }: Props) {
  const [desktop, setDesktop] = useState(false);
  const [about, setAbout] = useState(false);
  useEffect(() => { void api.about().then((info) => setDesktop(info.desktop)).catch(() => {}); }, []);
  return <main className="game-files-gate">
    <div className="game-files-gate-content">
      <header className="game-files-gate-banner">
        <img src="/brand/home-lockup-cream.png" alt="Divine Pulse" />
      </header>
      <section className="game-files-gate-sheet" aria-label="Import game files">
        <GameFilesSection desktop={desktop} />
        <AwakeningRuns toasts={toasts} runs={runs} onOpenRun={onOpenRun} />
        <button type="button" className="link-btn game-files-gate-about" onClick={() => setAbout(true)}>About</button>
      </section>
    </div>
    <Modal open={about} onClose={() => setAbout(false)} title="About"><AboutSection toasts={toasts} /></Modal>
    <Toasts state={toasts} />
  </main>;
}
