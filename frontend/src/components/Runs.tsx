import { CONCEPT_ICON } from "../icons/concepts";
import { RunProgressLine } from "./RunProgress";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, Battle, DeletedRun, type GameId, RunSummary, Unit } from "../api";
import { featuresOf, GAME_CHOICES, otherGameName } from "../games";
import { useRunBattles } from "../runBattles";
import { ToastState } from "./Toasts";
import { Icon, IconButton } from "./Icon";
import { useNav } from "../nav";
import { RunIcon, Segmented } from "./ui";
import { plural } from "../format";
import { MAX_LEN, cleanText, runNameError } from "../validation";
import { DetailCard, EmptyState, Facts, ListRow, MasterDetail, PageHeader, RowList, StatusChip } from "./layout";
import { BattleFacts, BattleKindChip, RunTotals } from "./battle/BattleList";
import { countedBattles } from "./battle/rosterRule";
import { CompareRuns } from "./battle/CompareRuns";
import { RunTransfer } from "./RunTransfer";
import { RulesetSection } from "./Ruleset";
import { carriesFiles } from "../fileDrop";
import { readKeptName, useKept } from "../keptChoices";
import { runsWithTag, tagsInUse } from "../runTags";
import { RunTagsEditor, TagChips, TagFilter } from "./RunTags";
import "./runs.css";

interface Props {
  runs: RunSummary[];
  activeRunId: string | null;
  onActivate: (id: string) => void;
  /** The run that was in use when it was deleted (`deleted`, its ID then) is back as `id`. */
  onReuse: (id: string, deleted: string) => void;
  toasts: ToastState;
  /** Changes when the active run's battles change, to read them again. */
  battleVersion: number;
}

export function Runs({ runs, activeRunId, onActivate, onReuse, toasts, battleVersion }: Props) {
  const nav = useNav();
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [game, setGame] = useState<GameId>("fe3h");
  const newError = name.trim() ? runNameError(name, runs) : null;
  const current = runs.find((r) => r.id === nav.route.id) ?? runs.find((r) => r.id === activeRunId) ?? runs[0] ?? null;
  const active = runs.find((r) => r.id === activeRunId);
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const [comparing, setComparing] = useState(false);
  const [dropped, setDropped] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  // The Tag filter, kept between visits; a tag no run carries any more lists every run.
  const [keptTag, setTag] = useKept("divine-pulse-runs-tag", readKeptName);
  const tag = tagsInUse(runs).find((t) => t.toLowerCase() === keptTag.toLowerCase()) ?? null;
  const shown = runsWithTag(runs, tag);

  // A file dragged anywhere over the window imports it, unless a window is already open over the page.
  useEffect(() => {
    let leaving = 0;
    const accepts = (e: DragEvent) => carriesFiles(e) && !document.querySelector(".modal-backdrop");
    const over = (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      // dragover repeats while the file is over the window, so silence means it left or the drag was cancelled.
      window.clearTimeout(leaving);
      leaving = window.setTimeout(() => setDragging(false), 200);
      setDragging(true);
    };
    const drop = (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      window.clearTimeout(leaving);
      setDragging(false);
      const files = e.dataTransfer?.files;
      if (files?.length === 1) setDropped(files[0]);
      else if (files?.length) toasts.push({ kind: "error", title: "Drop one file at a time" });
    };
    // Capture, so these answer before the window-wide guard in fileDrop.ts.
    window.addEventListener("dragover", over, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.clearTimeout(leaving);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("drop", drop, true);
    };
  }, [toasts]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || newError) return;
    try {
      const run = await api.createRun(cleanText(name), runs.some((r) => r.id === copyFrom) ? copyFrom : undefined, game);
      setName("");
      setCopyFrom("");
      toasts.push({ kind: "ok", title: `Created "${run.name}"` });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't create the run", body: (err as Error).message });
    }
  };

  return (
    <section className="runs-page">
      {dragging && <div className="runs-drop" role="status">Drop the file to import it</div>}
      <PageHeader
        title="Runs"
        status={active && <span>Active: {active.name}</span>}
        actions={runs.length >= 2 && <button type="button" className="btn small" onClick={() => setComparing(true)}><Icon name={CONCEPT_ICON.compare} /> Compare runs</button>}
      />
      {comparing && <CompareRuns runs={runs} initial={current?.id ?? null} onClose={() => setComparing(false)} />}
      <MasterDetail
        detail={current && <RunCard key={current.id} run={current} runs={runs} active={current.id === activeRunId} onActivate={onActivate} onReuse={onReuse} toasts={toasts} battleVersion={battleVersion} />}
      >
        <form className="new-run" onSubmit={create}>
          <label htmlFor="new-run-name">New run name</label>
          <div className="runs-create-row">
            <input
              id="new-run-name"
              placeholder="New run name, e.g. Azure Moon – Maddening"
              value={name}
              maxLength={MAX_LEN.runName + 10}
              onChange={(e) => setName(e.target.value)}
              className={newError ? "invalid" : ""}
              aria-invalid={!!newError}
              aria-describedby={newError ? "new-run-error" : undefined}
            />
            <button className="btn primary" type="submit" disabled={!name.trim() || !!newError}>
              Create Run
            </button>
          </div>
          {newError && <p id="new-run-error" className="field-hint error" role="status">{newError}</p>}
          <div><Segmented label="Game" value={game} onChange={setGame} options={GAME_CHOICES} /></div>
          {runs.length > 0 && (
            <label className="runs-copy-from">
              Copy rules, plans and tags from
              <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">No run</option>
                {runs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          )}
          <div className="runs-transfer-actions">
            <button className="btn" type="button" onClick={() => setTransfer("import")}>Import</button>
            <button className="btn" type="button" onClick={() => setTransfer("export")}>Export</button>
          </div>
        </form>
        {transfer && <RunTransfer mode={transfer} runId={current?.id} runs={runs} toasts={toasts} onClose={() => setTransfer(null)} />}
        {dropped && <RunTransfer mode="import" dropped={dropped} runId={current?.id} runs={runs} toasts={toasts} onClose={() => setDropped(null)} />}
        {runs.length === 0 ? (
          <EmptyState title="No runs yet">Name your playthrough above to create it.</EmptyState>
        ) : (
          <>
            <TagFilter runs={runs} value={tag} onChange={(t) => setTag(t ?? "")} />
            <RowList>
              {shown.map((r) => (
                <ListRow
                  key={r.id}
                  selected={r.id === current?.id}
                  onClick={() => nav.go({ page: "runs", id: r.id })}
                  lead={<span className="runs-list-lead"><RunIcon route={r.route} />{r.id === activeRunId && <StatusChip tone="good">Active</StatusChip>}</span>}
                  title={<><span>{r.name}</span><RunProgressLine run={r} /></>}
                  facts={
                    <>
                      {otherGameName(r) && <span>{otherGameName(r)}</span>}
                      <span>{plural(r.unit_count, "unit")}</span>
                      <span>updated {new Date(r.updated_at).toLocaleDateString()}</span>
                      <TagChips tags={r.tags} max={3} />
                    </>
                  }
                />
              ))}
            </RowList>
          </>
        )}
        <DeletedRuns runs={runs} toasts={toasts} />
      </MasterDetail>
    </section>
  );
}

/** Runs deleted earlier, newest first, each with a way back, or erased for good after a question; nothing shows while there are none. */
function DeletedRuns({ runs, toasts }: { runs: RunSummary[]; toasts: ToastState }) {
  const nav = useNav();
  const [deleted, setDeleted] = useState<DeletedRun[]>([]);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.deletedRuns().then(
      (loaded) => { if (!cancelled) setDeleted(loaded); },
      () => { if (!cancelled) setDeleted([]); },
    );
    return () => { cancelled = true; };
  }, [runs]);

  const restore = async (entry: string) => {
    setRestoring(true);
    try {
      const run = await api.restoreRun(entry);
      setDeleted((list) => list.filter((r) => r.entry !== entry));
      toasts.push({ kind: "ok", title: `Restored "${run.name}"` });
      nav.go({ page: "runs", id: run.id });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't restore the run", body: (err as Error).message });
    } finally {
      setRestoring(false);
    }
  };

  const erase = async (r: DeletedRun) => {
    const battles = r.battle_count ? ` and its ${plural(r.battle_count, "battle")}` : "";
    if (!confirm(`Erase deleted run "${r.name}"${battles} for good?

This can't be undone: it can no longer be restored.`)) return;
    setRestoring(true);
    try {
      await api.eraseDeletedRun(r.entry);
      setDeleted((list) => list.filter((d) => d.entry !== r.entry));
      toasts.push({ kind: "ok", title: `Erased "${r.name}"` });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't erase the run", body: (err as Error).message });
    } finally {
      setRestoring(false);
    }
  };

  // Settings > Storage > See them (#/runs/deleted) opens the list and brings it into view.
  const fold = useRef<HTMLDetailsElement>(null);
  const asked = nav.route.tab === "deleted" && deleted.length > 0;
  useEffect(() => {
    if (!asked || !fold.current) return;
    fold.current.open = true;
    fold.current.scrollIntoView({ block: "nearest" });
  }, [asked]);

  if (deleted.length === 0) return null;
  return (
    <details className="runs-deleted" ref={fold}>
      <summary>Deleted runs ({deleted.length})</summary>
      <ul>
        {deleted.map((r) => (
          <li key={r.entry}>
            <div>
              <strong>{r.name}</strong>
              <span className="muted small">
                {plural(r.unit_count, "unit")}, {plural(r.battle_count, "battle")}, deleted {new Date(r.deleted_at).toLocaleDateString()}
              </span>
            </div>
            <span className="runs-deleted-actions">
              <button type="button" className="btn small" disabled={restoring} aria-label={`Restore ${r.name}`} onClick={() => restore(r.entry)}>
                Restore
              </button>
              <button type="button" className="btn small danger" disabled={restoring} aria-label={`Erase ${r.name} for good`} title="Erase for good, with its battles" onClick={() => erase(r)}>
                Erase
              </button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The selected run: its facts, its battles, and what can be done with it. */
function RunCard({ run, runs, active, onActivate, onReuse, toasts, battleVersion }: { run: RunSummary; runs: RunSummary[]; active: boolean; onActivate: (id: string) => void; onReuse: Props["onReuse"]; toasts: ToastState; battleVersion: number }) {
  const nav = useNav();
  const [renaming, setRenaming] = useState<string | null>(null);
  // The active run's battles are the copy History and the Roster share; another run's are read here.
  const shared = useRunBattles(active ? run.id : null, battleVersion);
  const [own, setOwn] = useState<Battle[] | null>(null);
  const [ownError, setOwnError] = useState(false);
  const [battleRetry, setBattleRetry] = useState(0);
  const battles = active ? (shared.state === "ready" ? shared.battles : null) : own;
  const battleError = active ? shared.state === "error" : ownError;
  const retryBattles = () => (active ? shared.retry() : setBattleRetry((n) => n + 1));
  // The run's roster: a guest's numbers count in the totals only once its key is on it (unknown: none counts).
  const [rosterKeys, setRosterKeys] = useState<ReadonlySet<string> | null>(null);
  // The roster itself, for the deaths the ruleset check looks at.
  const [units, setUnits] = useState<Unit[] | null>(null);
  const renameError = renaming !== null ? runNameError(renaming, runs, run) : null;

  useEffect(() => {
    let cancelled = false;
    setOwnError(false);
    if (active) return () => { cancelled = true; };
    api.battles(run.id).then(
      (loaded) => { if (!cancelled) setOwn(loaded); },
      () => { if (!cancelled) setOwnError(true); },
    );
    return () => { cancelled = true; };
  }, [run.id, run.updated_at, battleRetry, active]);

  useEffect(() => {
    let cancelled = false;
    // The card is this run's alone (keyed by it): what is shown stays up while a newer save is read.
    api.units(run.id).then(
      (loaded) => { if (!cancelled) { setRosterKeys(new Set(loaded.map((u) => u.key))); setUnits(loaded); } },
      () => { if (!cancelled) setRosterKeys((keys) => keys ?? new Set()); },
    );
    return () => { cancelled = true; };
  }, [run.id, run.updated_at]);
  const counted = useMemo(() => (battles && rosterKeys ? countedBattles(battles, rosterKeys) : null), [battles, rosterKeys]);

  const fail = (title: string) => (e: unknown) => toasts.push({ kind: "error", title, body: (e as Error).message });

  const saveRename = async (e: FormEvent) => {
    e.preventDefault();
    if (renaming === null || renameError) return;
    try {
      const oldName = run.name;
      const newName = cleanText(renaming);
      await api.renameRun(run.id, newName);
      setRenaming(null);
      if (newName === oldName) return;
      // Undo puts the old name back; the server refuses it if another run has taken that name since.
      toasts.push({
        kind: "ok",
        title: `Renamed "${oldName}" to "${newName}"`,
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            api.renameRun(run.id, oldName).then(
              () => toasts.push({ kind: "ok", title: `Put back the name "${oldName}"` }),
              fail("Couldn't put the old name back"),
            );
          },
        },
      });
    } catch (err) {
      fail("Couldn't rename the run")(err);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete run "${run.name}" and its ${run.unit_count} units?\n\nYou can restore it, with its battles, from Deleted runs on this page.`)) return;
    const name = run.name;
    const wasActive = active;
    try {
      const { entry } = await api.deleteRun(run.id);
      toasts.push({
        kind: "info",
        title: `Deleted "${name}"`,
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            api.restoreRun(entry).then(
              (back) => {
                // The run that was in use comes back in use, as if it had never gone.
                if (wasActive) onReuse(back.id, run.id);
                nav.go({ page: "runs", id: back.id });
              },
              (err: Error) => toasts.push({ kind: "error", title: `Couldn't bring back "${name}"`, body: err.message }),
            );
          },
        },
      });
    } catch (err) {
      fail("Couldn't delete the run")(err);
    }
  };

  const latest = counted?.slice(0, 3) ?? [];
  return (
    <DetailCard
      title={run.name}
      icon={<RunIcon route={run.route} />}
      label={`${run.name} run`}
      actions={
        <>
          {!active && <IconButton icon={CONCEPT_ICON.done} label="Make active" onClick={() => onActivate(run.id)} primary />}
          <IconButton icon={CONCEPT_ICON.edit} label="Rename" onClick={() => setRenaming(run.name)} />
          <IconButton icon={CONCEPT_ICON.delete} label="Delete" onClick={remove} className="danger" />
        </>
      }
    >
      <Facts
        rows={[
          ["Status", active ? <StatusChip tone="good">Active</StatusChip> : "Not active"],
          ["Units", run.unit_count],
          ...(otherGameName(run) ? [["Game", otherGameName(run)] as [string, string | null]] : []),
          ["Tags", <RunTagsEditor key="t" run={run} runs={runs} toasts={toasts} />],
          ["Updated", <span key="u" title={`Created ${new Date(run.created_at).toLocaleString()}`}>{new Date(run.updated_at).toLocaleString()}</span>],
          ["File", <code key="file">{run.id}.json</code>],
        ]}
      />
      {renaming !== null ? (
        <form className="rename" onSubmit={saveRename}>
          <input
            autoFocus
            value={renaming}
            maxLength={MAX_LEN.runName + 10}
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
            className={renameError ? "invalid" : ""}
            aria-invalid={!!renameError}
            aria-label="Run name"
          />
          <button className="btn small primary" type="submit" disabled={!!renameError}>
            Save
          </button>
          <button className="btn small" type="button" onClick={() => setRenaming(null)}>
            Cancel
          </button>
          {renameError && <span className="field-hint error">{renameError}</span>}
        </form>
      ) : null}
      <RulesetSection run={run} toasts={toasts} battles={battles} units={units} active={active} />
      {featuresOf(run).battles && <section className="block runs-battle-overview">
        <div className="sec-head"><h2>Battles</h2></div>
        {battleError ? (
          <div className="runs-battle-error" role="status">
            <p>Couldn't load this run's battles.</p>
            <button type="button" className="btn small" onClick={retryBattles}>Try again</button>
          </div>
        ) : battles === null ? (
          <p className="muted">Loading…</p>
        ) : battles.length === 0 ? (
          <p className="muted">No battles recorded yet.</p>
        ) : (
          <>
            {counted && <RunTotals battles={counted} />}
            <ul className="run-battles">
              {latest.map((b) => (
                <li key={b.id}>
                  <div className="runs-battle-heading">
                    <BattleKindChip battle={b} />
                    <time dateTime={b.started_at}>{new Date(b.started_at).toLocaleDateString()}</time>
                  </div>
                  <span className="list-row-facts">
                    <BattleFacts battle={b} />
                  </span>
                </li>
              ))}
            </ul>
            {active ? (
              <div className="link-row">
                <button type="button" className="link-btn more-btn" onClick={() => nav.go({ page: "history" })}>
                  {battles.length > latest.length ? `View all ${battles.length} battles in History` : "View battles in History"} <Icon name={CONCEPT_ICON.go} />
                </button>
              </div>
            ) : (
              <p className="muted small">Make this run active to open its battles and stats in History.</p>
            )}
          </>
        )}
      </section>}
    </DetailCard>
  );
}
