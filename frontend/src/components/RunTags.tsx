/** Run tags (#557): the chips a run shows on Home and the Runs page, the editor on its card, and the Runs page's
 * Tag filter. The rules live in ../runTags.ts. */
import { FormEvent, useState } from "react";
import { api, type RunSummary } from "../api";
import { MAX_TAGS, TAG_LEN, cleanTags, tagError, tagSuggestions, tagsInUse } from "../runTags";
import type { ToastState } from "./Toasts";
import "./run-tags.css";

/** A run's tags as small chips, or nothing when it has none. */
export function TagChips({ tags }: { tags?: readonly string[] }) {
  if (!tags?.length) return null;
  return (
    <span className="run-tags" aria-label={`Tags: ${tags.join(", ")}`}>
      {tags.map((t) => <span key={t} className="run-tag">{t}</span>)}
    </span>
  );
}

/** The Tags section of a run's card: its chips, each with a remove button, and a field to add one. */
export function RunTagsEditor({ run, runs, toasts }: { run: RunSummary; runs: RunSummary[]; toasts: ToastState }) {
  const tags = run.tags ?? [];
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const error = draft.trim() ? tagError(draft, tags) : null;
  const listId = `run-tag-options-${run.id}`;

  const save = async (next: string[], undo?: { title: string; previous: string[] }) => {
    setSaving(true);
    try {
      await api.setRunTags(run.id, cleanTags(next));
      if (undo) {
        toasts.push({
          kind: "ok",
          title: undo.title,
          ttl: 9000,
          action: {
            label: "Undo",
            run: () => {
              api.setRunTags(run.id, undo.previous).catch((err: Error) =>
                toasts.push({ kind: "error", title: "Couldn't put the tag back", body: err.message }));
            },
          },
        });
      }
      return true;
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't save the run's tags", body: (err as Error).message });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || error) return;
    if (await save([...tags, draft])) setDraft("");
  };

  return (
    <section className="block run-tags-editor">
      <div className="sec-head"><h2>Tags</h2></div>
      {tags.length > 0 ? (
        <ul className="run-tags" aria-label="This run's tags">
          {tags.map((t) => (
            <li key={t} className="run-tag">
              {t}
              <button
                type="button"
                className="run-tag-remove"
                aria-label={`Remove tag ${t}`}
                title="Remove"
                disabled={saving}
                onClick={() => save(tags.filter((x) => x !== t), { title: `Removed the tag "${t}"`, previous: tags })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No tags yet. Tags such as Maddening or Ironman let you find this run with the Tag filter.</p>
      )}
      {tags.length < MAX_TAGS && (
        <form className="run-tags-add" onSubmit={add}>
          <input
            value={draft}
            list={listId}
            maxLength={TAG_LEN + 10}
            placeholder="Add a tag"
            aria-label="New tag"
            aria-invalid={!!error}
            className={error ? "invalid" : ""}
            onChange={(e) => setDraft(e.target.value)}
          />
          <datalist id={listId}>
            {tagSuggestions(runs, tags).map((t) => <option key={t} value={t} />)}
          </datalist>
          <button type="submit" className="btn small" disabled={saving || !draft.trim() || !!error}>Add</button>
          {error && <span className="field-hint error" role="status">{error}</span>}
        </form>
      )}
    </section>
  );
}

/** The Runs page's Tag filter: every tag in use, or All runs. Hidden while no run has a tag. */
export function TagFilter({ runs, value, onChange }: { runs: RunSummary[]; value: string | null; onChange: (tag: string | null) => void }) {
  const tags = tagsInUse(runs);
  if (tags.length === 0) return null;
  return (
    <label className="run-tag-filter">
      Tag
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">All runs</option>
        {tags.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
    </label>
  );
}
