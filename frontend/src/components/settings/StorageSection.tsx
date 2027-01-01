/** Settings > Storage: disk space part by part and run by run, and backing up and restoring everything. */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useEffect, useRef, useState } from "react";
import { buildsApi } from "../../buildsApi";
import { api, type BackupFile, type StorageReport } from "../../api";
import { backupFileName, backupRuns, readBackup, type BackupRun } from "../../backupFile";
import { fileSize, plural } from "../../format";
import { eraseAllDeletedQuestion } from "../../storageActions";
import { ToastState } from "../Toasts";
import { useNav } from "../../nav";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { Group, Row } from "./SettingsRows";

export function StorageSection({ toasts, onSaves }: { toasts: ToastState; onSaves: () => void }) {
  const nav = useNav();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [erasing, setErasing] = useState(false);
  const eraseDeleted = async (bytes: number) => {
    setErasing(true);  // From the first click: listing them can take a moment, and a second click would ask twice.
    let erased = 0;
    let listed = 0;
    try {
      const list = await api.deletedRuns();
      listed = list.length;
      if (listed && !confirm(eraseAllDeletedQuestion(list, bytes))) return;
      for (const r of list) { await api.eraseDeletedRun(r.entry); erased += 1; }
      if (erased) toasts.push({ kind: "ok", title: `Erased ${plural(erased, "deleted run")}` });
    } catch (err) {
      toasts.push({ kind: "error", title: listed ? `Erased ${erased} of ${plural(listed, "deleted run")}` : "Couldn't list the deleted runs", body: (err as Error).message });
    } finally {
      setErasing(false);
    }
    setRetry((n) => n + 1);
  };
  const [measuring, setMeasuring] = useState(true);
  useEffect(() => {
    let live = true;
    setFailed(false);
    setMeasuring(true);
    api.storage().then((r) => { if (live) { setReport(r); setMeasuring(false); } }, () => { if (live) { setFailed(true); setMeasuring(false); } });
    return () => { live = false; };
  }, [retry]);
  if (failed) return <p className="notice" role="alert">Couldn't measure the data folder. <button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Try again</button></p>;
  if (!report) return <p className="set-empty" role="status">Measuring the data folder…</p>;
  const top = Math.max(1, ...report.parts.map((p) => p.bytes));
  const parts = [...report.parts].sort((a, b) => b.bytes - a.bytes);
  const all = (r: StorageReport["runs"][number]) => r.run_bytes + r.battles_bytes + r.set_aside_bytes;
  const runs = [...report.runs].sort((a, b) => all(b) - all(a));
  return (
    <>
      <Group
        title={`Disk space: ${fileSize(report.total)}`}
        right={<button type="button" className="btn small" disabled={measuring} onClick={() => setRetry((n) => n + 1)}>{measuring ? "Measuring…" : "Measure again"}</button>}
      >
        <ul className="storage-parts">
          {parts.map((p) => (
            <li key={p.id} title={p.note || undefined}>
              <span className="set-label">{p.label}</span>
              <span className="storage-action">
                {p.id === "deleted-runs" && (
                  <>
                    <button type="button" className="btn small" onClick={() => nav.go({ page: "runs", tab: "deleted" })} title="Restore or erase them one by one on Runs">See them</button>
                    <button type="button" className="btn small danger" disabled={erasing} onClick={() => void eraseDeleted(p.bytes)} title="Erase every deleted run, with its battles, for good">Erase all</button>
                  </>
                )}
                {p.id === "save-backups" && (
                  <button type="button" className="btn small" onClick={onSaves} title="Choose how many are kept, or delete snapshots">Game Saves</button>
                )}
              </span>
              <span className="storage-bar" aria-hidden><span style={{ width: `${(100 * p.bytes) / top}%` }} /></span>
              <span className="storage-size" title={plural(p.files, "file")}>{fileSize(p.bytes)}</span>
            </li>
          ))}
        </ul>
      </Group>
      <BackupGroup toasts={toasts} runCount={report.runs.length} onChange={() => setRetry((n) => n + 1)} />
      {runs.length > 0 && (
        <Group title="By run">
          <table className="storage-runs">
            <thead>
              <tr><th scope="col">Run</th><th scope="col">Roster and plans</th><th scope="col">Battles</th><th scope="col" title="Copies set aside as duplicates or deleted, for Undo">Set aside</th><th scope="col">Total</th></tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.run_id}>
                  <th scope="row">{r.name}</th>
                  <td>{fileSize(r.run_bytes)}</td>
                  <td>{r.battles_bytes ? fileSize(r.battles_bytes) : "—"}</td>
                  <td>{r.set_aside_bytes ? fileSize(r.set_aside_bytes) : "—"}</td>
                  <td>{fileSize(all(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Group>
      )}
    </>
  );
}

type SaveExport = { save_export?: (filename: string, jsonContent: string) => Promise<boolean> };

/** Back up everything: every run with its battles in one file, and Restore from a backup, after a question naming the
 * runs. Runs restored beside the ones here can be undone (they move to Deleted runs), as importing a run can. */
function BackupGroup({ toasts, runCount, onChange }: { toasts: ToastState; runCount: number; onChange: () => void }) {
  const [working, setWorking] = useState(false);
  const [pending, setPending] = useState<{ file: BackupFile; runs: BackupRun[] } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backUp = async () => {
    const native = (window as Window & { pywebview?: { api?: SaveExport } }).pywebview?.api;
    setWorking(true);
    try {
      if (!native?.save_export) throw new Error("The desktop save dialog is unavailable.");
      const file = await api.backup();
      if (await native.save_export(backupFileName(new Date()), JSON.stringify(file))) {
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
      const file = readBackup(await chosen.text());
      const names = (await api.runs()).runs.map((r) => r.name);
      setPending({ file, runs: backupRuns(file, names) });
    } catch (e) {
      toasts.push({ kind: "error", title: `Couldn't restore from ${chosen.name}`, body: (e as Error).message });
    }
  };
  const restore = async (replace: boolean) => {
    if (!pending) return;
    setWorking(true);
    try {
      const result = await api.restoreBackup(pending.file, replace);
      setPending(null);
      onChange();
      const done = [result.added.length && `added ${plural(result.added.length, "run")}`, result.replaced.length && `replaced ${plural(result.replaced.length, "run")}`, result.builds.length && `added ${plural(result.builds.length, "build")}`].filter(Boolean).join(", ");
      const added = result.added;
      toasts.push({
        kind: result.skipped.length ? "error" : "ok",
        title: done ? `Restored: ${done}` : "Nothing was restored",
        body: result.skipped.length ? `Skipped ${result.skipped.map((s) => `${s.name} (${s.why})`).join("; ")}.` : undefined,
        // Undo takes the added runs out again; with a run replaced too it would undo only half, so it isn't offered.
        ...(added.length && !result.replaced.length ? {
          ttl: 9000,
          action: {
            label: "Undo",
            run: () => {
              Promise.all([...added.map((r) => api.deleteRun(r.id)), ...result.builds.map((id) => buildsApi.remove(id))]).then(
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
  const same = pending?.runs.filter((r) => r.here).length ?? 0;
  const close = () => { if (!working) setPending(null); };
  return (
    <Group title="Back up">
      <Row label="Back up everything" hint="Every run with its battles, and your builds, in one file. Deleted runs are left out.">
        <button type="button" className="btn small" disabled={working || runCount === 0} onClick={() => void backUp()}>Back up…</button>
      </Row>
      <Row label="Restore from a backup">
        <button type="button" className="btn small" disabled={working} onClick={() => picker.current?.click()}>Choose file…</button>
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => void read(e.target.files?.[0])} />
      </Row>
      <Modal open={!!pending} onClose={close} title="Restore from a backup" icon={<Icon name={CONCEPT_ICON.storage} />} className="snap-confirm">
        {pending && (
          <>
            <ul className="backup-runs">
              {pending.runs.map((r, i) => (
                <li key={i}>
                  <strong>{r.name}</strong>
                  {r.here && <span className="snap-kind">Name in use</span>}
                  <span className="set-hint">{plural(r.battles, "battle")}</span>
                </li>
              ))}
            </ul>
            {same > 0 && <p>Add keeps your runs and names the added ones “(restored)”. Replace overwrites {same === 1 ? "your run" : `your ${same} runs`} of the same name and can't be undone.</p>}
            <div className="snap-confirm-actions">
              <button type="button" className="btn" disabled={working} onClick={close}>Cancel</button>
              {same > 0 && <button type="button" className="btn danger" disabled={working} onClick={() => void restore(true)}>Replace</button>}
              <button type="button" className="btn primary" disabled={working} onClick={() => void restore(false)}>{working ? "Restoring…" : `Add ${plural(pending.runs.length, "run")}`}</button>
            </div>
          </>
        )}
      </Modal>
    </Group>
  );
}
