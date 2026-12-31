/**
 * A recorded battle's note (#535): a line or two of the player's own about the battle as a whole, in the line under
 * the Battle page's title, written in a small window. History's cards, the Chronicle and Search battle logs show it too. Clearing a note offers Undo.
 */
import "./battle-note.css";
import { useContext, useEffect, useState } from "react";
import { api, type Battle } from "../../api";
import { isCompanion } from "../../companion";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { ToastContext } from "../Toasts";

/** The backend's limit (domain/battle.py MAX_NOTE). */
export const NOTE_MAX = 500;

/** Notes saved on this page, by battle id, until the run's battles are read again. */
const saved = new Map<string, string | null>();
/** A battle's note as last saved here, or as it was read. */
export const noteOf = (battle: Pick<Battle, "id" | "note">): string | null => (saved.has(battle.id) ? saved.get(battle.id)! : battle.note ?? null);

export function BattleNote({ battle }: { battle: Battle }) {
  const toasts = useContext(ToastContext);
  const [note, setNote] = useState(() => noteOf(battle));
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setNote(noteOf(battle)); setDraft(null); }, [battle.id, battle.note]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (text: string, undoable = true) => {
    const before = note;
    setBusy(true);
    // Through a promise, so a failure of any kind lets the buttons go again.
    Promise.resolve().then(() => api.setNote(battle.run_id, battle.id, text)).then(
      (r) => {
        saved.set(battle.id, r.note);
        setNote(r.note);
        setDraft(null);
        if (undoable && before && !r.note) {
          toasts?.push({ kind: "ok", title: "Cleared the note", body: `“${before}”`, ttl: 9000, action: { label: "Undo", run: () => save(before, false) } });
        }
      },
      () => toasts?.push({ kind: "error", title: "Couldn't save the note", body: "Try again in a moment." }),
    ).finally(() => setBusy(false));
  };

  // A phone shows the whole note where it stands: it is written on the PC.
  if (isCompanion()) return note ? <span className="battle-note read"><Icon name={CONCEPT_ICON.notes} /><span className="battle-note-text">{note}</span></span> : null;
  return (
    <>
      <button type="button" className={`battle-note${note ? "" : " empty"}`} onClick={() => setDraft(note ?? "")} title={note ?? undefined} aria-label={note ? `Edit the note: ${note}` : "Add a note"}>
        <Icon name={CONCEPT_ICON.notes} />
        <span className="battle-note-text">{note ?? "Add a note"}</span>
      </button>
      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        title="Note"
        icon={<Icon name={CONCEPT_ICON.notes} />}
        className="battle-note-window"
        footer={
          <>
            <span className="muted small">{(draft ?? "").length} / {NOTE_MAX}</span>
            <button type="button" className="btn small" onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
            <button type="button" className="btn small primary" onClick={() => save(draft ?? "")} disabled={busy}>Save</button>
          </>
        }
      >
        <textarea
          autoFocus
          value={draft ?? ""}
          maxLength={NOTE_MAX}
          rows={5}
          placeholder="What happened, what to try next time…"
          aria-label="Your note on this battle"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(draft ?? ""); }
          }}
        />
      </Modal>
    </>
  );
}
