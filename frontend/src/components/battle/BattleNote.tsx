/**
 * A recorded battle's note (#535): a line or two of the player's own about the battle as a whole, under the Battle
 * page's title. History's cards, the Chronicle and Search battle logs show it too. Clearing a note offers Undo.
 */
import "./battle-note.css";
import { useContext, useEffect, useRef, useState } from "react";
import { api, type Battle } from "../../api";
import { isCompanion } from "../../companion";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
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
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setNote(noteOf(battle)); setDraft(null); }, [battle.id, battle.note]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (draft !== null) box.current?.focus(); }, [draft !== null]); // eslint-disable-line react-hooks/exhaustive-deps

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

  if (draft !== null) {
    return (
      <form className="battle-note editing" onSubmit={(e) => { e.preventDefault(); save(draft); }}>
        <textarea
          ref={box}
          value={draft}
          maxLength={NOTE_MAX}
          rows={2}
          placeholder="What happened, what to try next time…"
          aria-label="Your note on this battle"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); setDraft(null); }
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(draft); }
          }}
        />
        <span className="battle-note-actions">
          <button type="submit" className="btn small primary" disabled={busy}>Save</button>
          <button type="button" className="btn small" onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
          <span className="muted small">{draft.length}/{NOTE_MAX}</span>
        </span>
      </form>
    );
  }
  if (!note) {
    if (isCompanion()) return null;
    return (
      <p className="battle-note empty">
        <button type="button" className="link-btn" onClick={() => setDraft("")}>
          <Icon name={CONCEPT_ICON.edit} /> Add a note
        </button>
      </p>
    );
  }
  return (
    <p className="battle-note">
      <span className="battle-note-text">{note}</span>
      {!isCompanion() && <button type="button" className="icon-btn battle-note-edit" onClick={() => setDraft(note)} title="Edit the note" aria-label="Edit the note">
        <Icon name={CONCEPT_ICON.edit} />
      </button>}
    </p>
  );
}
