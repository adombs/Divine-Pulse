/**
 * Settings > Games and emulators: the Fire Emblem games Divine Pulse knows, the emulators running now and the game
 * open in each (read from the window title), and emulator programs the player adds for a fork or a renamed copy.
 * The path list is saved with the page's Save bar. Styles: settings.css.
 */
import { useEffect, useState } from "react";
import { api, GamesOverview } from "../api";
import { addPath, describeRunning } from "../gamesView";
import { PLATFORM } from "../platform";

/** How often the running programs are looked at again while the section is open. */
const REFRESH_MS = 4000;

const PLACEHOLDER = PLATFORM === "windows" ? String.raw`D:\Citra\citra-qt.exe` : PLATFORM === "macos" ? "/Applications/Azahar.app/Contents/MacOS/azahar" : "/usr/bin/azahar";

export function GamesSection({ id, paths, setPaths }: { id: string; paths: string[]; setPaths: (p: string[]) => void }) {
  const [view, setView] = useState<GamesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    let live = true;
    const look = () => api.games().then((v) => { if (live) { setView(v); setError(null); } }, (e: Error) => { if (live) setError(e.message); });
    look();
    const timer = window.setInterval(look, REFRESH_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, []);

  const saved = new Map((view?.paths ?? []).map((p) => [p.path, p]));
  const add = () => {
    const next = addPath(paths, draft);
    setPaths(next);
    setDraft("");
  };
  const byConsole = (console: string) => (view?.emulators ?? []).filter((e) => e.console === console).map((e) => e.name).join(", ");

  return (
    <>
      <section className="set-group" aria-label="Running now">
        <header className="set-group-head"><h3>Running now</h3></header>
        <p className="set-group-note">
          Divine Pulse looks for these emulators among your running programs, and reads the open game from the window's
          title. {view && <>Nintendo Switch: {byConsole("switch")}. Nintendo 3DS: {byConsole("3ds")}.</>}
        </p>
        <div className="set-rows" aria-live="polite">
          {error && <p className="set-error" role="alert">Couldn't look at the running programs: {error}</p>}
          {!view && !error && <p className="muted">Looking…</p>}
          {view && view.running.length === 0 && (
            <p className="muted games-empty">No supported emulator is running. Start one, or add its program below if it has another name.</p>
          )}
          {view?.running.map((r) => {
            const { headline, detail } = describeRunning(r, view.games);
            return (
              <div key={r.pid} className={`set-row games-running${r.game ? " has-game" : ""}`}>
                <div className="set-text">
                  <span className="set-label">{headline}</span>
                  <span className="set-hint">{detail}</span>
                  {r.path && <span className="set-hint games-path"><code>{r.path}</code>{r.added && " · added by you"}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="set-group" aria-label="Emulator programs">
        <header className="set-group-head"><h3>Emulator programs</h3></header>
        <p className="set-group-note">
          Add an emulator by its program file when Divine Pulse doesn't find it by name, such as a Citra fork it doesn't
          know or a renamed copy. Save to start looking for it.
        </p>
        <div className="set-rows">
          {paths.length === 0 && <p className="muted games-empty">None added.</p>}
          {paths.map((p) => {
            const known = saved.get(p);
            return (
              <div key={p} className="set-row games-path-row">
                <div className="set-text">
                  <code className="games-path">{p}</code>
                  {known && !known.exists && <span className="set-error">No program at this path.</span>}
                  {!known && <span className="set-hint">Not saved yet.</span>}
                </div>
                <div className="set-control">
                  <button type="button" className="btn small" onClick={() => setPaths(paths.filter((q) => q !== p))} aria-label={`Remove ${p}`}>
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
          <div className="set-row wide">
            <div className="set-text">
              <label className="set-label" htmlFor={id + "-path"}>Add a program</label>
              <span className="set-hint">The emulator's full path, as Explorer's Copy as path gives it.</span>
            </div>
            <div className="set-control games-add">
              <input id={id + "-path"} type="text" value={draft} placeholder={PLACEHOLDER} spellCheck={false}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
              <button type="button" className="btn small" disabled={!draft.trim() || paths.length >= 20} onClick={add}>Add</button>
            </div>
          </div>
        </div>
      </section>

      <section className="set-group" aria-label="Games">
        <header className="set-group-head"><h3>Games</h3></header>
        <div className="set-rows">
          {view?.games.map((g) => (
            <div key={g.id} className="set-row">
              <div className="set-text">
                <span className="set-label">{g.name}</span>
                <span className="set-hint">{g.console_name} · {g.support === "full" ? "Roster, battles and everything else" : "Found when running; reading it is coming in 2.0"}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
