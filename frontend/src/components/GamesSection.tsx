/**
 * Settings > Games and emulators: the Fire Emblem games Divine Pulse knows, the emulators running now and the game
 * open in each (read from the window title), and emulator programs the player adds for a fork or a renamed copy.
 * The path list is saved with the page's Save bar. Styles: settings.css.
 */
import { useEffect, useState } from "react";
import { api, GamesOverview } from "../api";
import { addPath, describeRunning, SUPPORT_TEXT } from "../gamesView";
import { PLATFORM } from "../platform";
import { Group, Row } from "./settings/SettingsRows";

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
      <Group title="Running now">
        <div className="games-live" aria-live="polite">
          {error && <p className="games-line set-error" role="alert">Couldn't look at the running programs: {error}</p>}
          {!view && !error && <p className="games-line">Looking…</p>}
          {view && view.running.length === 0 && <p className="games-line">No emulator is running.</p>}
          {view?.running.map((r) => {
            const { headline, detail } = describeRunning(r, view.games);
            return (
              <div key={r.pid} className={`set-row wide games-running${r.game ? " has-game" : ""}`} title={r.path ?? undefined}>
                <div className="set-text">
                  <span className="set-label">{headline}</span>
                  <span className="set-hint">{detail}</span>
                </div>
              </div>
            );
          })}
        </div>
      </Group>

      <Group title="Games">
        {view?.games.map((g) => (
          <div key={g.id} className="set-row wide">
            <div className="set-text">
              <span className="set-label">{g.name}</span>
              <span className="set-hint">{SUPPORT_TEXT[g.support].listed}. {g.console_name}: {byConsole(g.console)}.</span>
            </div>
          </div>
        ))}
      </Group>

      <Group title="Other emulators">
        {paths.map((p) => {
          const known = saved.get(p);
          return (
            <Row
              key={p}
              label={<code className="path">{p}</code>}
              hint={known ? undefined : "Looked for once you save"}
              error={known && !known.exists ? "No program at this path" : undefined}
            >
              <button type="button" className="btn small" onClick={() => setPaths(paths.filter((q) => q !== p))} aria-label={`Remove ${p}`}>
                Remove
              </button>
            </Row>
          );
        })}
        <Row label="Add a program" hint="For a fork or a renamed copy that isn't found by itself: the full path of its program file" htmlFor={id + "-path"} wide>
          <span className="games-add">
            <input id={id + "-path"} type="text" value={draft} placeholder={PLACEHOLDER} spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
            <button type="button" className="btn small" disabled={!draft.trim() || paths.length >= 20} onClick={add}>Add</button>
          </span>
        </Row>
      </Group>
    </>
  );
}
