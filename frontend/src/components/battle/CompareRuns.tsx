/** The Compare runs window on the Runs page: two to four runs side by side, chapter by chapter. A top unit's name opens
 * their character in the Archive (the run may not be the one open, so not the Roster). */
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Battle, type RunSummary } from "../../api";
import { clock, plural } from "../../format";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon, IconButton } from "../Icon";
import { CharNameLink } from "../Links";
import { Modal } from "../Modal";
import { countedBattles } from "./rosterRule";
import { runsWithTag, tagsInUse } from "../../runTags";
import { FIGURES, MAX_COMPARED, compareRuns, firstPicks, type Comparison, type Figures } from "./runComparison";
import "./run-stats.css";
import "./compare-runs.css";

interface Props { runs: RunSummary[]; initial: string | null; onClose: () => void }
/** A run's battles as its statistics count them, or that they could not be loaded. */
type Loaded = { battles: Battle[] } | "error";

const show = (figure: keyof Figures, value: number | null) => value === null ? "—" : figure === "seconds" ? clock(value) : String(value);

export function CompareRuns({ runs, initial, onClose }: Props) {
  const [picked, setPicked] = useState<string[]>(() => firstPicks(runs, initial));
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [retry, setRetry] = useState(0);
  // Narrows the runs to add to one tag; runs already compared stay.
  const [tag, setTag] = useState<string | null>(null);
  const tags = tagsInUse(runs);
  // A run's data is loaded once per version of it; picking it again is instant.
  const versionOf = (id: string) => `${id}@${runs.find((r) => r.id === id)?.updated_at}`;

  // Each version is asked for once: what comes back is kept by version, so picking more runs meanwhile loses nothing.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const id of picked) {
      const version = versionOf(id);
      if (asked.current.has(version)) continue;
      asked.current.add(version);
      Promise.all([api.battles(id), api.units(id)]).then(
        ([battles, units]) => setLoaded((now) => ({ ...now, [version]: { battles: countedBattles(battles, new Set(units.map((u) => u.key))) } })),
        () => {
          asked.current.delete(version);
          setLoaded((now) => ({ ...now, [version]: "error" }));
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, retry, runs]);

  const toggle = (id: string) => setPicked((now) => now.includes(id) ? now.filter((p) => p !== id) : now.length < MAX_COMPARED ? [...now, id] : now);
  const chosen = picked.map((id) => runs.find((r) => r.id === id)).filter((r): r is RunSummary => !!r);
  const states = chosen.map((r) => loaded[versionOf(r.id)]);
  const failed = chosen.filter((_, i) => states[i] === "error");
  const ready = chosen.length > 0 && states.every((s) => s && s !== "error");
  const comparison = useMemo(() => ready ? compareRuns(chosen.map((r, i) => ({ id: r.id, name: r.name, battles: (states[i] as { battles: Battle[] }).battles }))) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, picked, loaded]);
  // While a run just added is read, the table keeps showing the others instead of the window jumping.
  const last = useRef<{ runs: RunSummary[]; comparison: Comparison } | null>(null);
  if (comparison) last.current = { runs: chosen, comparison };
  const table = comparison ? { runs: chosen, comparison } : last.current;
  const retryFailed = () => { setLoaded((now) => Object.fromEntries(Object.entries(now).filter(([, v]) => v !== "error"))); setRetry((n) => n + 1); };

  const others = (tag ? runsWithTag(runs, tag) : runs).filter((r) => !picked.includes(r.id));
  const full = picked.length >= MAX_COMPARED;

  return <Modal open onClose={onClose} title="Compare runs" icon={<Icon name={CONCEPT_ICON.compare} />} wide className="run-stats-popup compare-runs-popup"
    actions={<span className="compare-runs-picker">
      {tags.length > 0 && <label>Tag
        <select value={tag ?? ""} onChange={(e) => setTag(e.target.value || null)}>
          <option value="">All runs</option>
          {tags.map((t) => <option key={t} value={t}>{t}</option>)}
        </select></label>}
      <label>Add a run
        <select value="" disabled={full || !others.length} onChange={(e) => e.target.value && toggle(e.target.value)}>
          <option value="">{full ? `${MAX_COMPARED} runs at most` : others.length ? "Choose…" : tag ? "No other with this tag" : "No other run"}</option>
          {others.map((r) => <option key={r.id} value={r.id}>{r.name} ({plural(r.battle_count, "battle")})</option>)}
        </select></label>
    </span>}>
    {failed.length ? <div className="run-stats-state" role="alert"><Icon name={CONCEPT_ICON.warning} /><h3>Couldn't load the battles of {failed.map((r) => r.name).join(", ")}</h3>
      <span className="compare-runs-failed"><button type="button" className="btn primary" onClick={retryFailed}>Try again</button>
        <button type="button" className="btn" onClick={() => setPicked(picked.filter((id) => !failed.some((r) => r.id === id)))}>Leave out</button></span></div>
      : !chosen.length ? <div className="run-stats-state" role="status"><Icon name={CONCEPT_ICON.compare} /><h3>Add runs to compare</h3></div>
      : !table ? <div className="run-stats-loading" role="status" aria-busy="true"><span>Loading runs…</span></div>
      : <Result runs={table.runs} comparison={table.comparison} onRemove={toggle} />}
  </Modal>;
}

/** One table for everything, so each run keeps its column: its totals, its top units, then every chapter's figures. */
export function Result({ runs, comparison, onRemove }: { runs: RunSummary[]; comparison: ReturnType<typeof compareRuns>; onRemove?: (id: string) => void }) {
  const { totals, top, chapters } = comparison;
  const rows: { label: string; value: (t: typeof totals[number]) => string }[] = [
    { label: "Battles", value: (t) => String(t.battles) },
    { label: "Time in battle", value: (t) => clock(t.seconds) },
    { label: "Turns", value: (t) => show("turns", t.turns) },
    { label: "Units lost", value: (t) => String(t.losses) },
    { label: "Level-ups", value: (t) => String(t.level_ups) },
    { label: "Flawless battles", value: (t) => String(t.flawless) },
  ];
  const span = FIGURES.length;
  const section = (title: string) => <tr className="compare-section"><th scope="rowgroup" colSpan={1 + runs.length * span}>{title}</th></tr>;
  return <div className="run-stats-table-scroll compare-runs-result" tabIndex={0} role="region" aria-label="The runs side by side, scroll for more">
    <table className="run-stats-table compare-table">
      <thead><tr><th scope="col"><span className="sr-only">Figure</span></th>
        {runs.map((r) => <th scope="colgroup" colSpan={span} key={r.id} className="compare-run-start"><span className="compare-run-head"><span>{r.name}</span>
          {onRemove && <IconButton icon={CONCEPT_ICON.close} label={`Stop comparing ${r.name}`} onClick={() => onRemove(r.id)} />}</span></th>)}</tr></thead>
      <tbody>
        {rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{totals.map((t, i) => <td key={runs[i].id} colSpan={span} className="compare-run-start">{row.value(t)}</td>)}</tr>)}
        <tr><th scope="row">Top units by score</th>{top.map((units, i) => <td key={runs[i].id} colSpan={span} className="compare-run-start">
          {units.length ? <ol className="compare-top">{units.map((u) => <li key={u.key}><CharNameLink name={u.name} /><b>{u.score}</b></li>)}</ol> : "—"}</td>)}</tr>
      </tbody>
      {chapters.length > 0 && <tbody>
        {section("Chapter by chapter")}
        <tr className="compare-figures"><th scope="col">Battle</th>{runs.flatMap((r) => FIGURES.map((f) => <th scope="col" key={`${r.id}-${f.key}`} title={"hint" in f ? f.hint : undefined} className={f.key === "turns" ? "compare-run-start" : undefined}>{f.label}</th>))}</tr>
        {chapters.map((c) => <tr key={c.key}><th scope="row">{c.title}</th>
          {c.cells.flatMap((cell, i) => FIGURES.map((f) => {
            const best = c.best[f.key][i];
            return <td key={`${runs[i].id}-${f.key}`} className={`${f.key === "turns" ? "compare-run-start " : ""}${best ? "is-best" : ""}`} title={best ? "The best of these runs" : undefined}>
              {cell ? <>{show(f.key, cell[f.key])}{best && <span className="sr-only"> (best)</span>}</> : <span className="run-stats-unknown" title="Not in this run" aria-label="Not in this run">—</span>}</td>;
          }))}</tr>)}
      </tbody>}
    </table>
  </div>;
}
