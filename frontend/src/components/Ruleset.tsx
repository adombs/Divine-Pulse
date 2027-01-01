/**
 * A run's ruleset on the Runs page: its self-imposed rules in order, to add (one-click suggestions or the player's own),
 * edit, remove (with Undo) and reorder (drag a rule, or its arrows), each change saved at once. Share saves the ruleset as a picture at Export Team's sizes and
 * aspect ratios; the video export can show it as a page too (battle/RulesetPage.tsx).
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./ruleset.css";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, type Battle, type RunSummary, type Unit } from "../api";
import { useNav } from "../nav";
import { brokenByBattle, checkRules, checkSummary, type BrokeRule, type BrokenIn, type RuleCheck, type RuleLookup } from "../ruleCheck";
import { useReference } from "../reference/types";
import { characterKeyOfUnit } from "../portraits";
import { houseOfCharacter } from "./AffiliationIcon";
import { battleName } from "./battle/scenarios";
import { plural } from "../format";
import {
  addRule, hasRule, MAX_RULES, moveRule, removeRule, restoreRule, revertRuleEdit, RULE_CHECKS, RULE_DESCRIPTION_LEN, RULE_NAME_LEN, RULE_SUGGESTIONS, ruleCheckId,
  ruleError, rulesetColumns, sameRule, sanitizeRules, updateRule, type Rule, type RuleCheckId,
} from "../ruleset";
import { createRuleSaves } from "../ruleSaves";
import { canCopyPicture, copyPicture } from "../exporting/clipboard";
import { elementPng, picturePixels, pictureSize } from "../exporting/snapshot";
import { safeFilename, saveFiles } from "../exporting/save";
import { ExportActions, type ExportStatus } from "./ExportActions";
import { Icon, IconButton } from "./Icon";
import { Modal } from "./Modal";
import { Segmented } from "./ui";
import { ASPECTS, FitWidth, SIZES, TeamSheet, type Aspect } from "./TeamExport";
import type { ToastState } from "./Toasts";

/** The rules as a picture shows them: numbered, in columns read top to bottom. */
export function RulesetList({ rules, columns, width }: { rules: readonly Rule[]; columns: number; /** Laid out this wide (px; none: its columns' own width). */ width?: number }) {
  return (
    <ol className="ruleset-sheet" style={{ columnCount: columns, width: width ?? columns * RULE_COLUMN_W + (columns - 1) * RULE_COLUMN_GAP, columnGap: RULE_COLUMN_GAP }}>
      {rules.map((rule, i) => (
        <li key={`${i}-${rule.name}`} className="ruleset-sheet-rule">
          <span className="ruleset-sheet-number">{i + 1}</span>
          <span className="ruleset-sheet-text">
            <b>{rule.name}</b>
            {rule.description && <span>{rule.description}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
/** A column of rules in a picture, and the room between columns (px). */
export const RULE_COLUMN_W = 420;
export const RULE_COLUMN_GAP = 28;

/** What the check of one rule found, at the end of its row: kept, or how many battles broke it, opening their list. Nothing for a rule that isn't checked. */
function RuleCheckMark({ check, open, onToggle, listId }: { check: RuleCheck; open: boolean; onToggle: () => void; listId: string }) {
  if (check.state === "unchecked") return null;
  if (check.state === "kept") return <span className="ruleset-check kept" title={`Checked: ${check.looked}`}><Icon name={CONCEPT_ICON.done} /> Kept</span>;
  return (
    <button type="button" className={`ruleset-check broken${open ? " open" : ""}`} title={`Checked: ${check.looked}`} aria-expanded={open} aria-controls={listId} onClick={onToggle}>
      <Icon name={CONCEPT_ICON.warning} /> Broken in {plural(check.battles.length, "battle")} <Icon name={CONCEPT_ICON.down} />
    </button>
  );
}

/** The battles that broke a rule and what broke it there, under its row; they open from here while the run is active. */
function BrokenBattles({ battles, dates, active, id }: { battles: BrokenIn[]; dates: ReadonlyMap<string, string>; active: boolean; id: string }) {
  const nav = useNav();
  return (
    <ul className="ruleset-broken" id={id}>
      {battles.map((b) => (
        <li key={b.id}>
          {active ? (
            <button type="button" className="link-btn" onClick={() => nav.go({ page: "battle", id: b.id })}>{b.title}</button>
          ) : <b>{b.title}</b>}
          <time>{dates.has(b.id) ? new Date(dates.get(b.id)!).toLocaleDateString() : "—"}</time>
          <span>{b.why}</span>
        </li>
      ))}
    </ul>
  );
}

/** The house a route is played with, for the House only check. */
const ROUTE_HOUSE: Record<string, string> = {
  "black-eagles": "Black Eagles", cf: "Black Eagles", ss: "Black Eagles",
  "blue-lions": "Blue Lions", am: "Blue Lions",
  "golden-deer": "Golden Deer", vw: "Golden Deer",
};

/**
 * Each rule checked against a run's battles and roster (ruleCheck.ts), with what the reference data says about classes
 * and houses; null until all three are loaded. Shared by the Runs page and History, so both judge a run the same way.
 */
export function useRuleChecks(rules: readonly Rule[] | null, battles: readonly Battle[] | null, units: readonly Unit[] | null, route: string | null | undefined): RuleCheck[] | null {
  const ref = useReference();
  const lookup = useMemo<RuleLookup>(() => {
    const runHouse = ROUTE_HOUSE[route ?? ""] ?? null;
    if (!ref) return { runHouse };
    const types = new Map(ref.classes.map((c) => [c.name.toLowerCase(), c.types] as const));
    // By the roster unit, so a renamed Byleth is still the Professor; a unit not on the roster isn't judged.
    const roster = new Map((units ?? []).map((u) => [u.key, u] as const));
    return {
      classTypes: (name) => types.get(name.toLowerCase()),
      houseOf: (u) => {
        const unit = roster.get(u.key);
        return unit ? houseOfCharacter(ref, characterKeyOfUnit(unit)) : undefined;
      },
      runHouse,
    };
  }, [ref, units, route]);
  return useMemo(
    () => (rules && battles && units ? checkRules(rules, battles, units, battleName, lookup) : null),
    [rules, battles, units, lookup],
  );
}

/** A run's ruleset, loaded and checked against its battles as `useRuleChecks` does. Null while unknown, or when it can't be loaded. */
export function useRunRules(runId: string | null, version: number, battles: readonly Battle[] | null, units: readonly Unit[] | null, route: string | null | undefined): { rules: Rule[]; checks: RuleCheck[] } | null {
  const [rules, setRules] = useState<Rule[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setRules(null);
    if (!runId) return () => { cancelled = true; };
    api.ruleset(runId).then(
      (r) => { if (!cancelled) setRules(sanitizeRules(r.rules)); },
      () => { /* no rules */ },
    );
    return () => { cancelled = true; };
  }, [runId, version]);
  const checks = useRuleChecks(rules, battles, units, route);
  return useMemo(() => (rules && checks ? { rules, checks } : null), [rules, checks]);
}

/** The rules each of a run's battles broke, by battle id (`useRunRules`). Shared by History's cards and the Battle page. */
export function useRunRuleMarks(...run: Parameters<typeof useRunRules>): Map<string, BrokeRule[]> | null {
  const ruled = useRunRules(...run);
  return useMemo(() => ruled && brokenByBattle(ruled.rules, ruled.checks), [ruled]);
}

/** The Runs page's Ruleset section for one run. With its battles and roster, each rule Divine Pulse can see in them is
 * checked (ruleCheck.ts). */
export function RulesetSection({ run, toasts, battles = null, units = null, active = false }: {
  run: RunSummary;
  toasts: ToastState;
  battles?: Battle[] | null;
  units?: Unit[] | null;
  /** The active run: its battles open from the check's marks. */
  active?: boolean;
}) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  // The rule being edited, as it was and as typed. Found by what it was: it can move while its form is open.
  const [editing, setEditing] = useState<{ original: Rule; rule: Rule } | null>(null);
  const [draft, setDraft] = useState<Rule>({ name: "", description: "" });
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  /** The broken rule whose battles are listed, by name. */
  const [listed, setListed] = useState<string | null>(null);
  const checks = useRuleChecks(rules, battles, units, run.route);
  const summary = checks ? checkSummary(checks) : "";
  const dates = useMemo(() => new Map((battles ?? []).map((b) => [b.id, b.started_at] as const)), [battles]);
  // The card is one run's alone (keyed by it), and so are its saves.
  const [saves] = useState(() => createRuleSaves(
    async (next) => sanitizeRules((await api.setRuleset(run.id, next)).rules),
    setRules,
    (error) => toasts.push({ kind: "error", title: "Couldn't save the ruleset", body: error.message }),
  ));
  const commit = saves.commit;
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  useEffect(() => {
    let live = true;
    setFailed(false);
    const loaded = saves.reading();
    api.ruleset(run.id).then(
      (r) => { if (live) loaded(sanitizeRules(r.rules)); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [run.id, run.updated_at, retry, saves]);

  /** For an Undo: the rules as they are now. Once this section was left they may have changed, so they are read again. */
  const undoWith = (undo: (now: Rule[]) => void) => {
    if (here.current) { const now = saves.current(); if (now) undo(now); return; }
    api.ruleset(run.id).then(
      (r) => undo(sanitizeRules(r.rules)),
      (err: Error) => toasts.push({ kind: "error", title: "Couldn't undo", body: err.message }),
    );
  };

  // Rules already shown stay: the next save of the run reads them again.
  if (failed && rules === null) {
    return (
      <section className="block runs-ruleset">
        <div className="sec-head"><h2>Ruleset</h2></div>
        <div className="runs-battle-error" role="status">
          <p>Couldn't load this run's ruleset.</p>
          <button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Try again</button>
        </div>
      </section>
    );
  }
  if (rules === null) {
    return (
      <section className="block runs-ruleset">
        <div className="sec-head"><h2>Ruleset</h2></div>
        <p className="muted">Loading…</p>
      </section>
    );
  }

  const full = rules.length >= MAX_RULES;
  const draftError = draft.name.trim() || draft.description.trim() ? ruleError(draft, rules) : null;
  const editIndex = editing ? rules.findIndex((r) => sameRule(r, editing.original)) : -1;
  const editError = editing ? ruleError(editing.rule, rules.filter((_, i) => i !== editIndex)) : null;

  const addDraft = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim() || draftError || full) return;
    void commit(addRule(rules, draft));
    setDraft({ name: "", description: "" });
  };
  /** Remove a rule at once, with an Undo that puts it back where it was. */
  const remove = async (index: number) => {
    const rule = rules[index];
    if (!(await commit(removeRule(rules, index)))) return;
    toasts.push({
      kind: "info",
      title: `Removed "${rule.name}"`,
      ttl: 9000,
      action: {
        label: "Undo",
        run: () => undoWith((now) => {
          const back = restoreRule(now, index, rule);
          if (back.length === now.length) {
            toasts.push({ kind: "error", title: `Couldn't put "${rule.name}" back`, body: now.length >= MAX_RULES ? `The ruleset already has ${MAX_RULES} rules.` : "The ruleset already has that rule." });
            return;
          }
          void commit(back);
        }),
      },
    });
  };
  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || editIndex < 0 || editError) return;
    const original = rules[editIndex];
    const next = updateRule(rules, editIndex, editing.rule);
    const edited = next[editIndex];
    setEditing(null);
    if (sameRule(edited, original)) return;
    if (!(await commit(next))) return;
    toasts.push({
      kind: "ok",
      title: `Saved "${edited.name}"`,
      ttl: 9000,
      action: {
        label: "Undo",
        run: () => undoWith((now) => {
          const back = revertRuleEdit(now, edited, original);
          if (back.every((r, i) => r === now[i])) {
            toasts.push({ kind: "error", title: `Couldn't put "${original.name}" back`, body: "The rule was changed or removed since, or another rule has that name." });
            return;
          }
          void commit(back);
        }),
      },
    });
  };
  const drop = (to: number) => {
    if (dragging !== null && dragging !== to) void commit(moveRule(rules, dragging, to));
    setDragging(null);
    setOver(null);
  };

  return (
    <section className="block runs-ruleset">
      <div className="sec-head">
        <h2>Ruleset</h2>
        <div className="sec-head-right">
          {rules.length > 0 && !summary && <span className="muted small">{plural(rules.length, "rule")}</span>}
          {summary && (
            <span className={`status-chip ${checks?.some((c) => c.state === "broken") ? "bad" : "good"}`} title="Checked against the run's recorded battles. Rules without a check aren't counted: edit one to pick a check under Checked as.">{summary}</span>
          )}
          <button type="button" className="btn small" onClick={() => setSharing(true)} disabled={!rules.length} title={rules.length ? "Save the ruleset as an image, to share" : "Add a rule first"}>
            <Icon name={CONCEPT_ICON.share} /> Share
          </button>
        </div>
      </div>
      {rules.length === 0 ? (
        <p className="muted">No rules yet. Add one below.</p>
      ) : (
        <ol className="ruleset-rules">
          {rules.map((rule, i) => editing && editIndex === i ? (
            <li key={`editing-${rule.name}`} className="ruleset-rule editing">
              <form className="ruleset-form" onSubmit={saveEdit} onKeyDown={(e) => e.key === "Escape" && setEditing(null)}>
                <RuleFields rule={editing.rule} onChange={(rule) => setEditing({ original: editing.original, rule })} autoFocus idPrefix="rule-edit" />
                <div className="ruleset-form-actions">
                  <button className="btn small primary" type="submit" disabled={!!editError}>Save</button>
                  <button className="btn small" type="button" onClick={() => setEditing(null)}>Cancel</button>
                  {editError && <span className="field-hint error" role="status">{editError}</span>}
                </div>
              </form>
            </li>
          ) : (
            <li
              key={`${i}-${rule.name}`}
              className={`ruleset-rule${dragging === i ? " dragging" : ""}${over === i && dragging !== i ? " drop-here" : ""}`}
              draggable={!editing}
              onDragStart={(e) => { setDragging(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); }}
              onDragOver={(e) => { if (dragging === null) return; e.preventDefault(); setOver(i); }}
              onDragLeave={() => setOver((o) => (o === i ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(i); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
            >
              <span className="ruleset-grip" aria-hidden title="Drag to reorder"><Icon name={CONCEPT_ICON.drag} /></span>
              <span className="ruleset-number">{i + 1}</span>
              <span className="ruleset-text">
                <b>{rule.name}</b>
                {rule.description && <span>{rule.description}</span>}
              </span>
              {checks?.[i] && <RuleCheckMark check={checks[i]} open={listed === rule.name} onToggle={() => setListed(listed === rule.name ? null : rule.name)} listId={`rule-broken-${i}`} />}
              <span className="ruleset-actions">
                <IconButton icon={CONCEPT_ICON.up} label={`Move "${rule.name}" up`} onClick={() => void commit(moveRule(rules, i, i - 1))} disabled={i === 0} />
                <IconButton icon={CONCEPT_ICON.down} label={`Move "${rule.name}" down`} onClick={() => void commit(moveRule(rules, i, i + 1))} disabled={i === rules.length - 1} />
                <IconButton icon={CONCEPT_ICON.edit} label={`Edit "${rule.name}"`} onClick={() => setEditing({ original: rule, rule })} />
                <IconButton icon={CONCEPT_ICON.delete} label={`Remove "${rule.name}"`} onClick={() => void remove(i)} className="danger" />
              </span>
              {listed === rule.name && checks?.[i]?.state === "broken" && <BrokenBattles battles={checks[i].battles} dates={dates} active={active} id={`rule-broken-${i}`} />}
            </li>
          ))}
        </ol>
      )}
      <form className="ruleset-form ruleset-add" onSubmit={addDraft}>
        <RuleFields rule={draft} onChange={setDraft} idPrefix="rule-new" placeholder="Your own rule" />
        <div className="ruleset-form-actions">
          <button className="btn small primary" type="submit" disabled={!draft.name.trim() || !!draftError || full}>Add Rule</button>
          {full && <span className="field-hint">A ruleset holds at most {MAX_RULES} rules.</span>}
          {draftError && <span className="field-hint error" role="status">{draftError}</span>}
        </div>
      </form>
      <div className="ruleset-suggestions" aria-label="Common challenge rules">
        <p className="ruleset-suggestions-head">Common challenge rules</p>
        {RULE_SUGGESTIONS.map((group) => (
          <div key={group.title} className="ruleset-suggestion-group">
            <span className="ruleset-suggestion-title">{group.title}</span>
            <div className="ruleset-chips">
              {group.rules.map((s) => {
                const added = hasRule(rules, s.name);
                return (
                  <button
                    key={s.name}
                    type="button"
                    className={`ruleset-chip${added ? " added" : ""}`}
                    title={s.description}
                    aria-label={added ? `${s.name} (in the ruleset)` : `Add rule: ${s.name}`}
                    aria-pressed={added}
                    disabled={added || full}
                    onClick={() => void commit(addRule(rules, s))}
                  >
                    <Icon name={added ? CONCEPT_ICON.done : CONCEPT_ICON.add} /> {s.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {sharing && <RulesetShareDialog run={run} rules={rules} onClose={() => setSharing(false)} />}
    </section>
  );
}

function RuleFields({ rule, onChange, autoFocus, idPrefix, placeholder }: { rule: Rule; onChange: (rule: Rule) => void; autoFocus?: boolean; idPrefix: string; placeholder?: string }) {
  return (
    <div className="ruleset-fields">
      <input
        id={`${idPrefix}-name`}
        aria-label="Rule name"
        autoFocus={autoFocus}
        placeholder={placeholder ?? "Rule name"}
        value={rule.name}
        maxLength={RULE_NAME_LEN + 10}
        onChange={(e) => onChange({ ...rule, name: e.target.value })}
      />
      <input
        id={`${idPrefix}-description`}
        aria-label="Description (optional)"
        placeholder="What it means (optional)"
        value={rule.description}
        maxLength={RULE_DESCRIPTION_LEN + 10}
        onChange={(e) => onChange({ ...rule, description: e.target.value })}
      />
      <label className="ruleset-check-pick" title="Which check judges this rule against the run's recorded battles">
        <span>Checked as</span>
        <select
          id={`${idPrefix}-check`}
          value={ruleCheckId(rule)}
          onChange={(e) => onChange({ ...rule, check: e.target.value as RuleCheckId })}
        >
          <option value="none">Not checked</option>
          {RULE_CHECKS.map((c) => <option key={c.id} value={c.id}>{c.rule}</option>)}
        </select>
      </label>
    </div>
  );
}

const IMAGE_OPTIONS_KEY = "divine-pulse-export-ruleset";
/** The image's least width, and its sheet's padding across (team-export.css `.team-sheet`), so the list fills it. */
const IMAGE_WIDTH = 640;
const SHEET_PAD_X = 56;
interface ImageOptions {
  size: number;
  aspect: Aspect;
}
function loadImageOptions(): ImageOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(IMAGE_OPTIONS_KEY) ?? "{}") as Partial<ImageOptions>;
    return {
      size: SIZES.some(([k]) => k === saved.size) ? saved.size! : 1.5,
      aspect: ASPECTS.some(([a]) => a === saved.aspect) ? saved.aspect! : "auto",
    };
  } catch {
    return { size: 1.5, aspect: "auto" };
  }
}

/** Share: the ruleset as a picture, previewed as it will be saved. */
function RulesetShareDialog({ run, rules, onClose }: { run: RunSummary; rules: Rule[]; onClose: () => void }) {
  const [options, setOptionsState] = useState<ImageOptions>(loadImageOptions);
  const setOption = <K extends keyof ImageOptions>(key: K, value: ImageOptions[K]) => setOptionsState((o) => {
    const next = { ...o, [key]: value };
    try {
      localStorage.setItem(IMAGE_OPTIONS_KEY, JSON.stringify(next));
    } catch {
      // Not kept; fine.
    }
    return next;
  });
  const sheet = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const measure = () => setSize(sheet.current ? pictureSize(sheet.current) : [0, 0]);
    const observer = new ResizeObserver(measure);
    if (sheet.current) observer.observe(sheet.current);
    measure();
    return () => observer.disconnect();
  }, []);
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const working = status.kind === "working";
  const portrait = options.aspect === "9:16" || options.aspect === "4:5";
  const columns = rulesetColumns(rules.length, portrait);

  const exportImage = async () => {
    if (!sheet.current) return;
    setStatus({ kind: "working", done: 0, total: 1, label: "Making the image" });
    try {
      const blob = await elementPng(sheet.current, options.size);
      const saved = await saveFiles("png", [{ name: `${safeFilename(run.name)} ruleset.png`, blob }]);
      setStatus(saved ? { kind: "saved", where: saved } : { kind: "idle" });
    } catch (error) {
      setStatus({ kind: "error", message: (error as Error).message || "The image couldn't be made." });
    }
  };

  const copyImage = async () => {
    const el = sheet.current;
    if (!el) return;
    setStatus({ kind: "working", done: 0, total: 1, label: "Making the image" });
    try {
      await copyPicture(() => elementPng(el, options.size));
      setStatus({ kind: "copied" });
    } catch {
      setStatus({ kind: "error", message: "The picture couldn't be copied. Save it instead." });
    }
  };

  return (
    <Modal open wide className="team-export-modal" title="Share Ruleset" onClose={() => { if (!working) onClose(); }}>
      <div className="team-export">
        <div className="team-export-preview" aria-label="Preview">
          <figure className="team-export-figure">
            <figcaption>Ruleset</figcaption>
            <FitWidth>
              <TeamSheet ref={sheet} run={run} title="Ruleset" width={IMAGE_WIDTH} aspect={options.aspect} note={plural(rules.length, "rule")}>
                <RulesetList rules={rules} columns={columns} width={Math.max(columns * RULE_COLUMN_W + (columns - 1) * RULE_COLUMN_GAP, IMAGE_WIDTH - SHEET_PAD_X)} />
              </TeamSheet>
            </FitWidth>
          </figure>
        </div>
        <aside className="export-side" aria-label="Ruleset image options">
          <fieldset className="export-group" disabled={working}>
            <legend>Image</legend>
            <div className="export-pairs">
              <div className="wide team-choice">
                <span className="field-label">Aspect ratio</span>
                <Segmented<Aspect> label="Aspect ratio" value={options.aspect} onChange={(v) => setOption("aspect", v)} options={ASPECTS} />
              </div>
              <div className="wide team-choice">
                <span className="field-label">Size</span>
                <Segmented<string> label="Image size" value={String(options.size)} onChange={(v) => setOption("size", Number(v))} options={SIZES.map(([k, label]) => [String(k), label] as const)} />
              </div>
              <p className="export-sizes wide"><span>Ruleset <b>{picturePixels(size, options.size).map((n) => n.toLocaleString()).join(" × ")} px</b></span></p>
            </div>
          </fieldset>
          <ExportActions
            facts={[plural(rules.length, "rule"), "PNG image"]}
            status={status}
            action="Save image…"
            disabled={!rules.length}
            onExport={() => void exportImage()}
            onCopy={canCopyPicture() ? () => void copyImage() : undefined}
          />
        </aside>
      </div>
    </Modal>
  );
}
