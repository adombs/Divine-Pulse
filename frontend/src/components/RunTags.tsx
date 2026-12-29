/** Run tags (#557): the chips a run shows on Home and the Runs page, the editor on its card, and the Runs page's
 * Tag filter. The rules live in ../runTags.ts. */
import { FormEvent, useState } from "react";
import { api, type RunSummary } from "../api";
import { MAX_TAGS, TAG_LEN, cleanTags, tagError, tagSuggestions, tagsInUse } from "../runTags";
import { CONCEPT_ICON } from "../icons/concepts";
import { Icon } from "./Icon";
import type { ToastState } from "./Toasts";
import "./run-tags.css";

/** A run's tags as small chips, or nothing when it has none. Past `max`, the rest are a "+2" naming them on hover. */
export function TagChips({ tags, max = MAX_TAGS }: { tags?: readonly string[]; max?: number }) {
  if (!tags?.length) return null;
  const rest = tags.slice(max);
  return (
    <span className="run-tags" aria-label={`Tags: ${tags.join(", ")}`}>
      {tags.slice(0, max).map((t) => <span key={t} className="run-tag" title={t}>{t}</span>)}
      {rest.length > 0 && <span className="run-tag run-tag-rest" title={rest.join(", ")}>+{rest.length}</span>}
    </span>
  );
}

/** The Tags fact of a run's card: its chips, each with a remove button, and a small button that opens a field to add one. */
export function RunTagsEditor({ run, runs, toasts }: { run: RunSummary; runs: RunSummary[]; toasts: ToastState }) {
  const tags = run.tags ?? [];
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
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
    <div className="run-tags-editor">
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
              <Icon name={CONCEPT_ICON.close} />
            </button>
          </li>
        ))}
        {tags.length < MAX_TAGS && !adding && (
          <li>
            <button type="button" className="run-tag run-tag-add" onClick={() => setAdding(true)}>
              <Icon name={CONCEPT_ICON.add} /> Add tag
            </button>
          </li>
        )}
      </ul>
      {tags.length < MAX_TAGS && adding && (
        <form
          className="run-tags-add"
          onSubmit={add}
          onKeyDown={(e) => { if (e.key === "Escape") { setDraft(""); setAdding(false); } }}
          onBlur={(e) => { if (!draft.trim() && !e.currentTarget.contains(e.relatedTarget)) setAdding(false); }}
        >
          <input
            autoFocus
            value={draft}
            list={listId}
            maxLength={TAG_LEN + 10}
            placeholder="Maddening, Ironman…"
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
    </div>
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
