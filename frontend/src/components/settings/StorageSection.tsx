/** Settings > Storage: disk space part by part and run by run, and backing up and restoring everything. */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useEffect, useRef, useState } from "react";
import { api, type BackupFile, type StorageReport } from "../../api";
import { fileSize, plural } from "../../format";
import { eraseAllDeletedQuestion } from "../../storageActions";
import { ToastState } from "../Toasts";
import { useNav } from "../../nav";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { Group } from "./SettingsRows";

export function StorageSection({ toasts, onSaves }: { toasts: ToastState; onSaves: () => void }) {
  const nav = useNav();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [erasing, setErasing] = useState(false);
  const eraseDeleted = async (bytes: number) => {
    let list;
    try {
      list = await api.deletedRuns();
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't list the deleted runs", body: (err as Error).message });
      return;
    }
    if (list.length === 0) { setRetry((n) => n + 1); return; }
    if (!confirm(eraseAllDeletedQuestion(list, bytes))) return;
    setErasing(true);
    let erased = 0;
    try {
      for (const r of list) { await api.eraseDeletedRun(r.entry); erased += 1; }
      toasts.push({ kind: "ok", title: `Erased ${plural(erased, "deleted run")}` });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't erase every deleted run", body: `${erased} of ${list.length} erased. ${(err as Error).message}` });
    } finally {
      setErasing(false);
      setRetry((n) => n + 1);
    }
  };
  useEffect(() => {
    let live = true;
    setFailed(false);
    api.storage().then((r) => { if (live) setReport(r); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [retry]);
  if (failed) return <p className="notice" role="alert">Couldn't measure the data folder. <button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Try again</button></p>;
  if (!report) return <p className="muted" role="status">Measuring the data folder…</p>;
  const top = Math.max(1, ...report.parts.map((p) => p.bytes));
  const runs = [...report.runs].sort((a, b) => (b.run_bytes + b.battles_bytes + b.set_aside_bytes) - (a.run_bytes + a.battles_bytes + a.set_aside_bytes));
  return (
    <>
      <Group
        title="Disk space"
        right={<button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Measure again</button>}
        note={<>{fileSize(report.total)} in all. The data folder is <code className="storage-folder">{report.folder}</code>; your game's own saves aren't counted.</>}
      >
        <ul className="storage-parts">
          {report.parts.map((p) => (
            <li key={p.id}>
              <span className="storage-label"><b>{p.label}</b>{p.note && <span className="set-hint">{p.note}</span>}</span>
              <span className="storage-bar" aria-hidden><span style={{ width: `${(100 * p.bytes) / top}%` }} /></span>
              <span className="storage-size" title={plural(p.files, "file")}>{fileSize(p.bytes)}</span>
              {p.id === "deleted-runs" && (
                <span className="storage-action">
                  <button type="button" className="link-btn" onClick={() => nav.go({ page: "runs" })} title="Restore or erase them one by one on Runs">See them</button>
                  <button type="button" className="btn small danger" disabled={erasing} onClick={() => eraseDeleted(p.bytes)} title="Erase every deleted run, with its battles, for good">Erase all</button>
                </span>
              )}
              {p.id === "save-backups" && (
                <span className="storage-action">
                  <button type="button" className="link-btn" onClick={onSaves} title="Choose how many backups are kept, or delete snapshots">Game Saves</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Group>
      <BackupGroup toasts={toasts} size={report.runs.reduce((n, r) => n + r.run_bytes + r.battles_bytes, 0)} runCount={report.runs.length} onChange={() => setRetry((n) => n + 1)} />
      {runs.length > 0 && (
        <Group title="By run" note="Each run's own files: the run itself, its recorded battles, and battles it set aside.">
          <div className="table-wrap">
            <table className="units storage-runs">
              <thead>
                <tr><th className="left">Run</th><th title="The run file: roster, plans and ruleset">Roster and plans</th><th>Battles</th><th>Set aside</th><th>In all</th></tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.run_id}>
                    <td className="left">{r.name}</td>
                    <td className="num">{fileSize(r.run_bytes)}</td>
                    <td className="num">{fileSize(r.battles_bytes)}</td>
                    <td className="num">{r.set_aside_bytes ? fileSize(r.set_aside_bytes) : "—"}</td>
                    <td className="num"><b>{fileSize(r.run_bytes + r.battles_bytes + r.set_aside_bytes)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      )}
    </>
  );
}

type SaveExport = { save_export?: (filename: string, jsonContent: string) => Promise<boolean> };

/** Back up everything: every run with its battles in one file, and Restore from a backup, after a question naming the
 * runs. Runs restored beside the ones here can be undone (they move to Deleted runs), as importing a run can. */
function BackupGroup({ toasts, size, runCount, onChange }: { toasts: ToastState; size: number; runCount: number; onChange: () => void }) {
  const [working, setWorking] = useState(false);
  const [pending, setPending] = useState<{ file: BackupFile; here: Set<string> } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backUp = async () => {
    const native = (window as Window & { pywebview?: { api?: SaveExport } }).pywebview?.api;
    setWorking(true);
    try {
      if (!native?.save_export) throw new Error("The desktop save dialog is unavailable.");
      const file = await api.backup();
      const day = new Date().toISOString().slice(0, 10);
      if (await native.save_export(`Divine Pulse backup ${day}.json`, JSON.stringify(file))) {
        toasts.push({
          kind: file.skipped.length ? "error" : "ok",
          title: `Backed up ${plural(file.runs.length, "run")}`,
          body: file.skipped.length ? `Left out, as they couldn't be read: ${file.skipped.join(", ")}.` : undefined,
        });
      }
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't back up", body: (e as Error).message });
    } finally {
      setWorking(false);
    }
  };
  const read = async (chosen?: File) => {
    if (picker.current) picker.current.value = "";
    if (!chosen) return;
    try {
      const file = JSON.parse(await chosen.text()) as BackupFile;
      if (file?.format !== "divine-pulse-backup" || !Array.isArray(file.runs)) throw new Error("This isn't a Divine Pulse backup. A single run's file goes in Runs → Import.");
      const here = new Set((await api.runs()).runs.map((r) => r.name.trim().toLowerCase()));
      setPending({ file, here });
    } catch (e) {
      toasts.push({ kind: "error", title: `Couldn't read ${chosen.name}`, body: e instanceof SyntaxError ? "The file isn't JSON." : (e as Error).message });
    }
  };
  const restore = async (replace: boolean) => {
    if (!pending) return;
    setWorking(true);
    try {
      const result = await api.restoreBackup(pending.file, replace);
      setPending(null);
      onChange();
      const done = [result.added.length && `added ${plural(result.added.length, "run")}`, result.replaced.length && `replaced ${plural(result.replaced.length, "run")}`].filter(Boolean).join(", ");
      const added = result.added;
      toasts.push({
        kind: result.skipped.length ? "error" : "ok",
        title: done ? `Restored: ${done}` : "Nothing was restored",
        body: result.skipped.length ? `Skipped ${result.skipped.map((s) => `${s.name} (${s.why})`).join("; ")}.` : undefined,
        ...(added.length ? {
          ttl: 9000,
          action: {
            label: "Undo",
            run: () => {
              Promise.all(added.map((r) => api.deleteRun(r.id))).then(
                () => { onChange(); toasts.push({ kind: "info", title: `Moved ${plural(added.length, "restored run")} to Deleted runs` }); },
                (e: Error) => toasts.push({ kind: "error", title: "Couldn't undo the restore", body: e.message }),
              );
            },
          },
        } : {}),
      });
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't restore", body: (e as Error).message });
    } finally {
      setWorking(false);
    }
  };
  const same = pending ? pending.file.runs.filter((r) => pending.here.has(String(r.run?.name ?? "").trim().toLowerCase())).length : 0;
  return (
    <Group title="Back up" note="Every run, with its roster, plans, ruleset and recorded battles, in one file: before reinstalling, moving to another computer, or trying something risky. Deleted runs and set-aside battles are left out.">
      <div className="backup-actions">
        <button type="button" className="btn small" disabled={working || runCount === 0} onClick={() => void backUp()}>Back up everything…</button>
        <span className="set-hint">{plural(runCount, "run")}, about {fileSize(size)}</span>
        <button type="button" className="btn small" disabled={working} onClick={() => picker.current?.click()}>Restore from a backup…</button>
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => void read(e.target.files?.[0])} />
      </div>
      <Modal open={!!pending} onClose={() => { if (!working) setPending(null); }} title="Restore from a backup" icon={<Icon name={CONCEPT_ICON.runs} />} className="backup-restore">
        {pending && (
          <>
            <p>{plural(pending.file.runs.length, "run")} in this backup:</p>
            <ul className="backup-runs">
              {pending.file.runs.map((r, i) => {
                const name = String(r.run?.name ?? "A run");
                return (
                  <li key={`${name}-${i}`}>
                    <b>{name}</b> <span className="muted small">{plural(Array.isArray(r.battles) ? r.battles.length : 0, "battle")}{pending.here.has(name.trim().toLowerCase()) ? " · a run here has this name" : ""}</span>
                  </li>
                );
              })}
            </ul>
            <p className="set-hint">
              {same
                ? `Add beside keeps the runs here and names the restored ones "(restored)". Replace puts ${plural(same, "run")} here back as the backup has ${same === 1 ? "it" : "them"}, battles and all, and can't be undone.`
                : "They are added beside the runs here."}
            </p>
            <div className="backup-restore-actions">
              <button type="button" className="btn primary" disabled={working} onClick={() => void restore(false)}>Add beside the runs here</button>
              {same > 0 && <button type="button" className="btn danger" disabled={working} onClick={() => void restore(true)}>Replace {plural(same, "run")} with the same name</button>}
              <button type="button" className="btn" disabled={working} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </>
        )}
      </Modal>
    </Group>
  );
}
