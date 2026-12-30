import { useEffect, useRef, useState } from "react";
import { api, type GameAssetsJob, type GameFilesScan, type GameFilesStatus, type GameFilesSuggestions, type GameFilesVerify } from "../../api";
import { loadGameAssetsStatus } from "../../gameAssets";
import { useEvents } from "../../useEvents";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { SectionHead } from "../ui";
import { Group, Row } from "../settings/SettingsRows";
import { cleanPath, mergeNspPaths, splitPath, suggestedStart } from "./selection";
import { formatElapsed, importSteps } from "./progress";
import { ImportContents } from "./ImportContents";
import "../settings-game-files.css";

const DLC_NAMES: Record<string, string> = {
  cindered_shadows: "Cindered Shadows", new_attire: "New Attire", auxiliary_battle_maps: "Auxiliary Battle Maps",
  additional_quests: "Additional Quests", additional_support_items: "Additional Support Items",
  officers_academy_uniform: "Officers Academy Uniform",
};
const dlcName = (id: string) => DLC_NAMES[id] ?? id;
function ImportProgress({ job }: { job: GameAssetsJob }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { steps, current, detail, done, total, note } = importSteps(job);
  return <>
    <div className="game-files-progress-head">
      <strong>Importing game files</strong>
      {job.started && <span className="hint" title="Time since the import started">{formatElapsed(now - job.started)}</span>}
    </div>
    <ol className="game-files-steps">
      {steps.map((step, i) => <li key={step} className={i < current ? "done" : i === current ? "current" : "pending"} aria-current={i === current ? "step" : undefined}>
        <span className="game-files-step-mark" aria-hidden="true">{i < current ? <Icon name={CONCEPT_ICON.done} /> : i + 1}</span>
        <span>{step}{i < current && <span className="sr-only"> (done)</span>}</span>
      </li>)}
    </ol>
    <div className="game-files-step-detail">
      <span>{detail}</span>
      <progress aria-label={detail} max={total || 1} value={total ? Math.min(done, total) : undefined} />
      {note && <span className="hint game-files-path">{note}</span>}
    </div>
    <p className="hint">{job.source === "nsp" ? "Unpacking NSP files can take 10 minutes or more. " : "This can take a few minutes. "}Keep Divine Pulse open until it finishes.</p>
  </>;
}

export function GameFilesSection({ desktop, heading = true }: { desktop: boolean; heading?: boolean }) {
  const [status, setStatus] = useState<GameFilesStatus | null>(null);
  const [dump, setDump] = useState("");
  const [source, setSource] = useState<"dump" | "nsp">("dump");
  const [nsps, setNsps] = useState<string[]>([]);
  const [pathDraft, setPathDraft] = useState("");
  const [keys, setKeys] = useState("");
  const [scan, setScan] = useState<GameFilesScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [keepDumps, setKeepDumps] = useState(false);
  const [destination, setDestination] = useState("");
  const [verification, setVerification] = useState<GameFilesVerify | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reimport, setReimport] = useState(() => new URLSearchParams(window.location.search).has("replace_import"));
  // Where the emulator the player already uses keeps prod.keys and the game's NSPs: filled in once, into empty fields.
  const [suggestions, setSuggestions] = useState<GameFilesSuggestions | null>(null);
  const [nspsFrom, setNspsFrom] = useState<string | null>(null);
  const [keysFrom, setKeysFrom] = useState<string | null>(null);
  const suggested = useRef(false);
  useEffect(() => {
    void api.gameFilesStatus().then(setStatus).catch((err: Error) => setError(err.message));
  }, []);
  useEvents({ game_assets: (data) => {
    const next = data as GameFilesStatus;
    if (next && typeof next.available === "boolean") setStatus(next);
  } });
  const running = status?.job?.state === "running";
  // Reprocess opens the choices under the card: bring them into view.
  const flowHead = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (reimport) flowHead.current?.parentElement?.scrollIntoView({ block: "nearest" }); }, [reimport]);
  useEffect(() => {
    if (source !== "nsp" || suggestions) return;
    let live = true;
    void api.gameFilesSuggestions().then((found) => { if (live) setSuggestions(found); }).catch(() => undefined);
    return () => { live = false; };
  }, [source, suggestions]);
  useEffect(() => {
    if (!suggestions || suggested.current) return;
    suggested.current = true;
    const start = suggestedStart(nsps, keys, suggestions);
    setNsps(start.nsps); setKeys(start.keys); setNspsFrom(start.nspsFrom); setKeysFrom(start.keysFrom);
  }, [suggestions, nsps, keys]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void api.gameFilesStatus().then((result) => {
        setStatus(result);
        if (result.available && result.job?.state !== "running") void loadGameAssetsStatus(true);
      }).catch((err: Error) => setError(err.message));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => {
    setScan(null);
    if (source !== "dump" || !dump.trim() || running) { setScanning(false); return; }
    let live = true;
    setScanning(true);
    const timer = window.setTimeout(() => {
      void api.scanGameFiles(cleanPath(dump)).then((result) => { if (live) { setScan(result); setError(""); } }).catch((err: Error) => { if (live) setError(err.message); }).finally(() => { if (live) setScanning(false); });
    }, 350);
    return () => { live = false; window.clearTimeout(timer); };
  }, [dump, running, source]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const parts = scan?.parts;
  const importable = !!scan?.importable;
  const reason = !dump.trim() ? "Choose a dump folder." : scanning ? "Checking the folder..." : !scan ? "Choose a readable dump folder." : !importable ? "Resolve the problems above before importing." : "";
  const showFlow = !status?.available || reimport || running || status?.job?.state === "failed";
  const nspReason = !nsps.length ? "Add your base game, update and any DLC NSP files." : !keys.trim() ? "Choose your prod.keys file to continue." : keepDumps && !destination.trim() ? "Enter a new folder for the extracted files." : "";
  return <>
    {heading && <SectionHead>Game files</SectionHead>}
    <div className="game-files-layout">
      {status?.error && <p className="field-hint error" role="alert">{status.error}</p>}
      {status?.available && <Group
        title="Your import"
        right={<div className="settings-actions">
          <button type="button" className="btn small" disabled={busy || running} onClick={() => setReimport(true)}>Reprocess</button>
          <button type="button" className="btn small" disabled={busy || running} onClick={() => action(async () => setVerification(await api.verifyGameFiles()))}>Check files</button>
          <button type="button" className="btn small" disabled={busy || running} onClick={() => setConfirm(true)}>Remove</button>
        </div>}
      >
        <Row label={status.version ? `Game version ${status.version}` : "Game files"} hint={status.dlc?.length ? `DLC: ${status.dlc.map(dlcName).join(", ")}` : "No DLC"}>
          <span className="set-hint game-files-when">{[`${(status.files ?? 0).toLocaleString()} files`, status.created && `imported ${new Date(status.created).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`].filter(Boolean).join(" \u00b7 ")}</span>
        </Row>
        <ImportContents status={status} />
        {verification && <div className="set-row wide" role="status"><div className="set-text"><span className="set-label">{verification.ok ? "All files are in order" : "Some files are damaged or missing"}</span><span className="set-hint">{verification.checked.toLocaleString()} files checked{verification.ok ? "" : ". Reprocess to repair them."}</span>{(verification.errors.length > 0 || verification.warnings.length > 0) && <details className="set-hint"><summary>Details</summary><ul>{[...verification.errors, ...verification.warnings].map((item, i) => <li key={i}>{item}</li>)}</ul></details>}</div></div>}
      </Group>}
      {showFlow && !running && status && <div className="game-files-flow">
        <h2 ref={flowHead}>Choose your game files</h2>
        <div className="game-files-choices game-files-source" role="radiogroup" aria-label="Game file source">
          <label className="game-files-choice"><input type="radio" name="source" checked={source === "dump"} onChange={() => setSource("dump")} /><span><strong>Dump folder</strong><span className="hint">A folder containing the game's RomFS and ExeFS.</span></span></label>
          <label className="game-files-choice"><input type="radio" name="source" checked={source === "nsp"} onChange={() => setSource("nsp")} /><span><strong>NSP files</strong><span className="hint">Base game, update and any DLC, plus prod.keys.</span></span></label>
        </div>
        {source === "dump" && <>
        <div className="game-files-folder"><label><span className="field-label">Dump folder</span><input value={dump} onChange={(e) => setDump(e.target.value)} /></label>
          {desktop && <button type="button" className="btn" disabled={busy} onClick={() => action(async () => { const result = await api.pickGameFilesFolder(); if (result.path) setDump(result.path); })}>Browse</button>}
        </div>
        {scanning && <p role="status">Checking folder...</p>}
        {scan && <section className="game-files-results"><h2>What was found</h2>
          {scan.version && <p>Version {scan.version}</p>}
          <ul className="game-files-parts">{parts?.map((part) => <li key={part.id}><Icon name={part.found ? CONCEPT_ICON.done : CONCEPT_ICON.warning} className={part.found ? "found" : part.required ? "missing-required" : "missing-optional"} /><div><strong>{part.name}</strong>{part.detail && <span className="game-files-detail">{part.detail}</span>}{!part.found && <span className="hint">{part.required ? "Missing (required)" : "Not found"}</span>}</div></li>)}</ul>
          {scan.problems.length ? <div className="game-files-warning" role="alert"><Icon name={CONCEPT_ICON.warning} /><ul>{scan.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div> : !importable && <p role="alert">This game build cannot be imported.</p>}
        </section>}
        </>}
        {source === "nsp" && <div className="game-files-nsp">
          <section className="game-files-selection" aria-labelledby="nsp-selection-title">
            <div className="game-files-selection-head">
              <div><h3 id="nsp-selection-title">Selected NSP files</h3></div>
              {desktop && <button type="button" className="btn" disabled={busy} aria-describedby="nsp-selection-help" onClick={() => action(async () => { const result = await api.pickGameFilesNsps(); setNsps((current) => mergeNspPaths(current, result.paths)); })}><Icon name={CONCEPT_ICON.add} />Add NSP files</button>}
            </div>
            {nsps.length > 0 ? <>
              <div className="game-files-selection-summary"><span role="status">{nsps.length} {nsps.length === 1 ? "file" : "files"} selected</span><button type="button" className="link-btn" disabled={busy} onClick={() => { setNsps([]); setNspsFrom(null); }}>Clear selection</button></div>
              {nspsFrom && <p className="hint">Found in {nspsFrom}'s game folders. Check they're the files you want to import.</p>}
              <ul className="game-files-selected">{nsps.map((path) => {
                const [folder, name] = splitPath(path);
                return <li key={path}><div><strong>{name}</strong>{folder && <span className="hint game-files-path">{folder}</span>}</div><button type="button" className="btn small" disabled={busy} aria-label={`Remove ${name}`} title={`Remove ${path}`} onClick={() => setNsps((current) => current.filter((item) => item !== path))}>Remove</button></li>;
              })}</ul>
            </> : <p className="game-files-selection-empty">No NSP files selected.</p>}
            <details className="game-files-manual" open={desktop ? undefined : true}>
              <summary>Add file paths manually</summary>
              <div className="game-files-folder"><label><span className="field-label">NSP file paths</span><textarea rows={3} value={pathDraft} disabled={busy} onChange={(e) => setPathDraft(e.target.value)} placeholder="One full file path per line" /></label><button type="button" className="btn" disabled={busy || !pathDraft.trim()} onClick={() => { setNsps((current) => mergeNspPaths(current, pathDraft.split(/\r?\n/))); setPathDraft(""); }}>Add paths</button></div>
            </details>
          </section>
          <div className="game-files-keys"><div className="game-files-folder"><label><span className="field-label">prod.keys</span><input value={keys} disabled={busy} placeholder="Path to your prod.keys file" onChange={(e) => { setKeys(e.target.value); setKeysFrom(null); }} /></label>{desktop && <button type="button" className="btn" disabled={busy} onClick={() => action(async () => { const result = await api.pickGameFilesKeys(); if (result.path) { setKeys(result.path); setKeysFrom(null); } })}>Choose keys</button>}</div><p className="hint">{keysFrom ? <>Found in {keysFrom}'s folder. <button type="button" className="link-btn" disabled={busy} onClick={() => { setKeys(""); setKeysFrom(null); }}>Clear</button></> : "Required to read your NSP files."}</p></div>
          <label><input type="checkbox" checked={keepDumps} disabled={busy} onChange={(e) => setKeepDumps(e.target.checked)} /> Keep extracted files after a successful import</label>
          {keepDumps && <label><span className="field-label">New extraction folder</span><input value={destination} disabled={busy} onChange={(e) => setDestination(e.target.value)} placeholder="Full path to a new folder" /></label>}
        </div>}
        <div className="game-files-import"><div>{source === "dump" ? <><button type="button" className="btn primary" disabled={busy || scanning || !importable} onClick={() => action(async () => { const result = await api.importGameFiles(cleanPath(dump)); setStatus((old) => old ? { ...old, job: result.job } : old); })}>{status.available ? "Re-import game files" : "Import game files"}</button>{reason && <p className="hint">{reason}</p>}</> : <><button type="button" className="btn primary" disabled={busy || !!nspReason} onClick={() => action(async () => { const result = await api.importGameFilesNsps(nsps, cleanPath(keys), keepDumps ? destination.trim() : undefined); setStatus((old) => old ? { ...old, job: result.job } : old); })}>{status.available ? "Re-import game files" : "Import game files"}</button>{nspReason && <p className="hint">{nspReason}</p>}</>}</div>{status.available && reimport && <button type="button" className="link-btn" disabled={busy} onClick={() => setReimport(false)}>Cancel re-import</button>}</div>
      </div>}
      {status?.job && status.job.state !== "idle" && <div className="game-files-card game-files-progress" aria-live="polite">
        {running ? <ImportProgress job={status.job} /> : <strong>{status.job.state === "done" ? "Import complete" : "Import failed"}</strong>}
        {status.job.state === "failed" && <><span>{status.job.error || "The game files could not be imported."}</span><span>{status.available ? "Your previous import is still available." : "Check your selected files and try again."}</span></>}
        {status.job.state === "done" && <span>{[status.version, `${status.files ?? 0} files`, status.created && new Date(status.created).toLocaleString()].filter(Boolean).join(" \u00b7 ")}</span>}
      </div>}
      {error && <p className="field-hint error" role="alert">{error}</p>}
    </div>
    <Modal open={confirm} onClose={() => setConfirm(false)} title="Remove imported files" className="snap-confirm">
      <p>Remove the imported game files? The app shows its import screen until you import them again. Your runs aren't touched.</p>
      <div className="snap-confirm-actions">
        <button type="button" className="btn" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => action(async () => { await api.removeGameFiles(); setConfirm(false); await loadGameAssetsStatus(true); })}>Remove</button>
      </div>
    </Modal>
  </>;
}
