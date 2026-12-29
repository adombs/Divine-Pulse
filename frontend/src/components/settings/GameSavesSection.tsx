/** Settings > Game saves: the game's save folder, its automatic snapshots and restoring them. */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useEffect, useState } from "react";
import { api, SaveBackupStatus, SaveFolderBackups, SaveSnapshot } from "../../api";
import { ToastState } from "../Toasts";
import { IS_LINUX, PLATFORM } from "../../platform";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { Group, Row } from "./SettingsRows";

/** Whose game saves are found without being asked for. */
const SAVES_FOUND = IS_LINUX ? "Eden's and Ryubing's" : "Eden's, Astris's and Ryubing's";

function saveName(file: string): string {
  const [folder, name] = file.includes("/") ? [file.slice(0, file.lastIndexOf("/")), file.slice(file.lastIndexOf("/") + 1)] : ["", file];
  const slot = /^slot(\d+)$/i.exec(name);
  const label = slot ? `Slot ${Number(slot[1]) + 1}` : SAVE_NAMES[name.toLowerCase()] ?? name;
  return folder ? `${folder}: ${label}` : label;
}
const SAVE_NAMES: Record<string, string> = { auto: "Autosave", suspend: "Suspend", system: "System" };
const KIND_LABEL: Record<SaveSnapshot["kind"], string> = { auto: "Automatic", manual: "Manual", restore: "Before restore" };
/** Rows shown before "Show older". */
const SNAPSHOTS_SHOWN = 8;

function listNames(files: string[], most = 4): string {
  const names = files.map(saveName);
  return names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`;
}

function snapshotTime(time: string, seconds = false): string {
  const when = new Date(time);
  return Number.isNaN(when.getTime()) ? time : when.toLocaleString(undefined, {
    weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}),
  });
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
/** "2 minutes ago", "yesterday". */
function timeAgo(time: string, now = Date.now()): string {
  const seconds = (new Date(time).getTime() - now) / 1000;
  if (Number.isNaN(seconds)) return "";
  if (Math.abs(seconds) < 45) return "just now";
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2629800], ["year", 31557600]];
  let unit = steps[0];
  for (const step of steps) if (Math.abs(seconds) >= step[1]) unit = step;
  return RELATIVE.format(Math.round(seconds / unit[1]), unit[0]);
}

/** What a snapshot holds, against the one before it: changed saves, and slots that are new or gone. */
function snapshotSummary(s: SaveSnapshot): string {
  if (s.changed === null) return `${s.files.length} save files`;
  if (s.changed.length === 0) return "No saves changed since the snapshot before";
  const added = new Set(s.added ?? []);
  const removed = new Set(s.removed ?? []);
  const changed = s.changed.filter((f) => !added.has(f) && !removed.has(f));
  return [
    changed.length ? `Changed: ${listNames(changed)}` : "",
    added.size ? `New: ${listNames([...added])}` : "",
    removed.size ? `Gone: ${listNames([...removed])}` : "",
  ].filter(Boolean).join(" · ");
}

/** Snapshots taken within the same minute need their seconds to be told apart. */
function sameMinute(a: string, b: string): boolean {
  return a.slice(0, 16) === b.slice(0, 16);
}

/** Game Saves: snapshots of the whole save folder (every slot, the autosave, the suspend save and the system file
 * together), taken when the game saves or with Back Up Now, and restored together. */
export function GameSavesSection({ toasts, id, limit, setLimit, invalid, folder, setFolder }: {
  toasts: ToastState;
  id: string;
  limit: string;
  setLimit: (v: string) => void;
  invalid: boolean;
  folder: string;
  setFolder: (v: string) => void;
}) {
  const [status, setStatus] = useState<SaveBackupStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<{ save: SaveFolderBackups; snapshot: SaveSnapshot } | null>(null);
  // After a restore: when the restored saves are from, and the "Before restore" snapshot kept of the saves it replaced (Undo restore puts that back).
  const [restored, setRestored] = useState<{ save: string; time: string; kept: SaveSnapshot | null; undone?: boolean } | null>(null);
  const [deleting, setDeleting] = useState<{ save: SaveFolderBackups; snapshot: SaveSnapshot } | null>(null);
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const refresh = () => api.saveBackups().then(setStatus, () => setStatus(null));
  // New snapshots appear as the game saves, and the game opening or closing changes whether a restore can run.
  useEffect(() => {
    let live = true;
    const load = () => api.saveBackups().then((s) => { if (live) setStatus(s); }, () => { if (live) setStatus(null); });
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  const open = async () => {
    try {
      await api.openSaveBackups();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't open the folder", body: (e as Error).message });
    }
  };
  const backUpNow = async (save: SaveFolderBackups) => {
    setBusy(save.id);
    try {
      await api.takeSaveSnapshot(save.id);
      toasts.push({ kind: "ok", title: "Saves backed up", body: "This snapshot stays until you delete it." });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't back up the saves", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const restore = async () => {
    if (!restoring) return;
    setBusy(restoring.snapshot.id);
    try {
      const done = await api.restoreSaveSnapshot(restoring.save.id, restoring.snapshot.id);
      setRestored({ save: restoring.save.id, time: done.restored.time, kept: done.kept });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't restore the saves", body: (e as Error).message });
      await refresh();
    } finally {
      setBusy(null);
    }
  };
  // Puts back the saves the restore replaced, from its "Before restore" snapshot, through the same restore call.
  const undoRestore = async () => {
    if (!restored?.kept || restored.undone) return;
    const kept = restored.kept;
    setBusy(kept.id);
    try {
      await api.restoreSaveSnapshot(restored.save, kept.id);
      setRestored({ ...restored, undone: true });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't undo the restore", body: (e as Error).message });
      await refresh();
    } finally {
      setBusy(null);
    }
  };
  const closeRestore = () => {
    if (busy) return;
    setRestoring(null);
    setRestored(null);
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(deleting.snapshot.id);
    try {
      const { save, snapshot } = deleting;
      await api.deleteSaveSnapshot(save.id, snapshot.id);
      setDeleting(null);
      // The snapshot is set aside, not erased, while Undo is offered (the backend keeps it a little longer).
      toasts.push({
        kind: "info",
        title: "Snapshot deleted",
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            api.undeleteSaveSnapshot(save.id, snapshot.id)
              .then(() => refresh())
              .catch((e) => toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message }));
          },
        },
      });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't delete the snapshot", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const found = status?.sources ?? [];
  const gameOpen = status?.game_running ?? false;
  const now = Date.now();
  // What a restore would remove: save files there now that the snapshot doesn't have.
  const removedByRestore = restoring ? restoring.save.current.files.filter((f) => !restoring.snapshot.files.includes(f)) : [];
  return (
    <>
      {status?.saves.map((save) => {
        const shown = showAll[save.id] ? save.snapshots : save.snapshots.slice(0, SNAPSHOTS_SHOWN);
        const hidden = save.snapshots.length - shown.length;
        // Several snapshots can hold the saves as they are now: the newest of them says so.
        const nowId = save.snapshots.find((s) => s.current)?.id;
        return (
          <Group
            key={save.id}
            title={status.saves.length > 1 ? `Snapshots: ${save.id}` : "Snapshots"}
            right={(
              <button type="button" className="btn small" disabled={!save.found || busy !== null} onClick={() => void backUpNow(save)}>
                {busy === save.id ? "Backing up…" : "Back Up Now"}
              </button>
            )}
            note={<>
              A snapshot holds all your saves at one moment: every slot, the autosave, the suspend save and the system file. Restoring one puts
              them all back together, with the game closed.
              {status.saves.length > 1 && <> From <code className="path">{save.path}</code>.</>}
              {!save.found && " The save folder isn't there now: restoring a snapshot makes it again."}
            </>}
          >
            {gameOpen && (
              <div className="snap-warning" role="status">
                <Icon name={CONCEPT_ICON.warning} /> The game is open. Close it to restore a snapshot: it keeps your saves in memory and would write over them.
              </div>
            )}
            {save.snapshots.length === 0 ? (
              <div className="set-row wide"><span className="set-hint">No snapshots yet. One is taken the next time the game saves, or press Back Up Now.</span></div>
            ) : (
              <ul className="snap-list">
                {shown.map((snap, i) => {
                  const neighbours = [save.snapshots[i - 1], save.snapshots[i + 1]].filter(Boolean);
                  const time = snapshotTime(snap.time, neighbours.some((n) => sameMinute(n.time, snap.time)));
                  return (
                    <li key={snap.id} className={`snap-row${snap.id === nowId ? " is-current" : ""}`}>
                      <div className="snap-text">
                        <span className="snap-time">
                          {time}
                          <span className={`snap-kind kind-${snap.kind}`}>{KIND_LABEL[snap.kind]}</span>
                          {snap.id === nowId && <span className="snap-kind kind-now">Your saves now</span>}
                        </span>
                        <span className="set-hint">{timeAgo(snap.time, now)} · {snapshotSummary(snap)}</span>
                      </div>
                      <div className="snap-actions">
                        <button type="button" className="btn small" disabled={gameOpen || busy !== null || snap.current}
                          aria-label={`Restore the snapshot of ${time}`}
                          title={snap.current ? "Your saves are already as this snapshot has them" : gameOpen ? "Close the game first" : "Put every save back as it was then"}
                          onClick={() => { setRestored(null); setRestoring({ save, snapshot: snap }); }}>
                          Restore
                        </button>
                        <button type="button" className="icon-btn snap-delete" disabled={busy !== null} aria-label={`Delete the snapshot of ${time}`}
                          title="Delete" onClick={() => setDeleting({ save, snapshot: snap })}>
                          <Icon name={CONCEPT_ICON.delete} />
                        </button>
                      </div>
                    </li>
                  );
                })}
                {(hidden > 0 || showAll[save.id]) && save.snapshots.length > SNAPSHOTS_SHOWN && (
                  <li className="snap-more">
                    <button type="button" className="link-btn" onClick={() => setShowAll((all) => ({ ...all, [save.id]: !all[save.id] }))}>
                      {hidden > 0 ? `Show ${hidden} older` : "Show fewer"}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </Group>
        );
      })}
      <Group title="Options">
        <Row label="Automatic snapshots to keep" htmlFor={id}
          hint="Taken whenever the game saves: the newest is kept, plus this many older ones. 0 turns them off. Back Up Now and Before restore snapshots stay until you delete them."
          error={invalid ? "Enter a whole number from 0 to 100." : undefined}>
          <input id={id} type="number" min={0} max={100} step={1}
            value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={invalid} />
        </Row>
        <Row label="Save folder" htmlFor={id + "-folder"} wide
          // FE3H Recomp only runs on Windows, and Astris only on a Mac.
          hint={folder.trim() ? `Leave empty to find ${SAVES_FOUND}${PLATFORM === "windows" ? " and FE3H Recomp's" : ""} saves automatically.`
            : found.length ? <>Found: {found.map((f) => <code key={f} className="path">{f}</code>)}</>
            : `None found yet. ${SAVES_FOUND} are found automatically${PLATFORM === "windows" ? ", and FE3H Recomp's once it has run with Divine Pulse open" : ""}. Or paste the folder here.`}>
          <input id={id + "-folder"} type="text" value={folder} placeholder="Automatic" onChange={(e) => setFolder(e.target.value)} />
        </Row>
        {status && (
          <Row label="Snapshots folder" wide hint="Where the snapshots are kept, one folder each.">
            <span className="with-unit set-path">
              <code className="path">{status.folder}</code>
              <button type="button" className="btn small" onClick={open}>
                Open
              </button>
            </span>
          </Row>
        )}
      </Group>
      <Modal open={restoring !== null} onClose={closeRestore} title={restored?.undone ? "Restore undone" : restored ? "Saves restored" : "Restore saves?"} className="snap-confirm">
        {restoring && !restored && (
          <>
            <dl className="snap-compare">
              <dt>Restoring</dt>
              <dd>
                <strong>{snapshotTime(restoring.snapshot.time, true)}</strong>
                <span>{KIND_LABEL[restoring.snapshot.kind]} snapshot · {restoring.snapshot.files.length} save files</span>
              </dd>
              <dt>Replacing</dt>
              <dd>
                <strong>Your saves now</strong>
                <span>{restoring.save.current.time ? `Last saved ${snapshotTime(restoring.save.current.time)} (${timeAgo(restoring.save.current.time, now)})` : "No save files"}</span>
              </dd>
            </dl>
            {removedByRestore.length > 0 && (
              <p className="snap-warning">
                <Icon name={CONCEPT_ICON.warning} /> Removed, as they came after this snapshot: {listNames(removedByRestore, 6)}.
              </p>
            )}
            <p>Every slot, the autosave, the suspend save and the system file go back together. Your saves now are kept first, as a “Before restore” snapshot, so you can go back to them.</p>
            {gameOpen && <p className="snap-warning" role="alert"><Icon name={CONCEPT_ICON.warning} /> Close the game first.</p>}
            <div className="snap-confirm-actions">
              <button type="button" className="btn" disabled={busy !== null} onClick={closeRestore}>Cancel</button>
              <button type="button" className="btn primary" disabled={busy !== null || gameOpen} onClick={() => void restore()}>
                {busy ? "Restoring…" : "Restore"}
              </button>
            </div>
          </>
        )}
        {restored && (
          <>
            {restored.undone ? (
              <p role="status">Your saves are back as they were before the restore. Start the game and load a save to carry on.</p>
            ) : (
              <p role="status">
                Your saves are as they were on <strong>{snapshotTime(restored.time, true)}</strong>. Start the game and load a save to carry on.
                {restored.kept && " The saves you had are kept as “Before restore”."}
              </p>
            )}
            {restored.kept && !restored.undone && gameOpen && <p className="snap-warning" role="alert"><Icon name={CONCEPT_ICON.warning} /> Close the game first to undo the restore.</p>}
            <div className="snap-confirm-actions">
              {restored.kept && !restored.undone && (
                <button type="button" className="btn" disabled={busy !== null || gameOpen} onClick={() => void undoRestore()}>
                  {busy ? "Undoing…" : "Undo restore"}
                </button>
              )}
              <button type="button" className="btn primary" disabled={busy !== null} onClick={closeRestore}>Done</button>
            </div>
          </>
        )}
      </Modal>
      <Modal open={deleting !== null} onClose={() => { if (!busy) setDeleting(null); }} title="Delete snapshot?" className="snap-confirm">
        {deleting && (
          <>
            <p>
              {deleting.snapshot.kind === "restore"
                ? <>This is the copy of your saves from just before a restore: the way back to them. </>
                : deleting.snapshot.kind === "manual" ? <>You took this one with Back Up Now, so it isn't replaced automatically. </> : null}
              Delete the snapshot of {snapshotTime(deleting.snapshot.time, true)}? You can undo this for a few seconds. Your saves themselves aren’t touched.
            </p>
            <div className="snap-confirm-actions">
              <button type="button" className="btn" disabled={busy !== null} onClick={() => setDeleting(null)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy !== null} onClick={() => void remove()}>
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

/** Version and the data folder, so it's easy to back up, move to another PC, or find the log. Also shown in a window
 * from the game files gate, so its groups don't depend on the Settings page around them. */
/** Settings > Storage: how much disk space each part of the data folder and each run uses, with a way to free the
 * parts that can be freed: Deleted runs are erased here after a question; game save backups go to Game Saves, where
 * how many are kept is set and single snapshots are deleted. */
