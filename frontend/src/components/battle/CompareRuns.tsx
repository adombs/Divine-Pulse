/** The Compare runs window on the Runs page: two to four runs side by side, chapter by chapter. A top unit's name opens
 * their character in the Archive (the run may not be the one open, so not the Roster). */
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type RunSummary } from "../../api";
import { clock, plural } from "../../format";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { CharNameLink } from "../Links";
import { Modal } from "../Modal";
import { countedBattles } from "./rosterRule";
import { runsWithTag, tagsInUse } from "../../runTags";
import { FIGURES, MAX_COMPARED, MIN_COMPARED, compareRuns, type Figures } from "./runComparison";
import "./run-stats.css";
import "./compare-runs.css";

interface Props { runs: RunSummary[]; initial: string | null; onClose: () => void }
/** A run's battles as its statistics count them, or that they could not be loaded. */
type Loaded = { battles: Battle[] } | "error";

const show = (figure: keyof Figures, value: number | null) => value === null ? "—" : figure === "seconds" ? clock(value) : String(value);

export function CompareRuns({ runs, initial, onClose }: Props) {
  const [picked, setPicked] = useState<string[]>(() => (initial && runs.some((r) => r.id === initial) ? [initial] : []));
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [retry, setRetry] = useState(0);
  // Narrows the runs to pick from to one tag; runs already picked stay listed.
  const [tag, setTag] = useState<string | null>(null);
  const tags = tagsInUse(runs);
  const listed = tag ? runs.filter((r) => picked.includes(r.id) || runsWithTag([r], tag).length) : runs;
  // A run's data is loaded once per version of it; picking it again is instant.
  const versionOf = (id: string) => `${id}@${runs.find((r) => r.id === id)?.updated_at}`;

  useEffect(() => {
    let cancelled = false;
    for (const id of picked) {
      const version = versionOf(id);
      if (loaded[version] && loaded[version] !== "error") continue;
      if (loaded[version] === "error" && !retry) continue;
      Promise.all([api.battles(id), api.units(id)]).then(
        ([battles, units]) => { if (!cancelled) setLoaded((now) => ({ ...now, [version]: { battles: countedBattles(battles, new Set(units.map((u) => u.key))) } })); },
        () => { if (!cancelled) setLoaded((now) => ({ ...now, [version]: "error" })); },
      );
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, retry]);

  const toggle = (id: string) => setPicked((now) => now.includes(id) ? now.filter((p) => p !== id) : now.length < MAX_COMPARED ? [...now, id] : now);
  const chosen = picked.map((id) => runs.find((r) => r.id === id)).filter((r): r is RunSummary => !!r);
  const states = chosen.map((r) => loaded[versionOf(r.id)]);
  const failed = states.some((s) => s === "error");
  const ready = chosen.length >= MIN_COMPARED && states.every((s) => s && s !== "error");
  const comparison = useMemo(() => ready ? compareRuns(chosen.map((r, i) => ({ id: r.id, name: r.name, battles: (states[i] as { battles: Battle[] }).battles }))) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, picked, loaded]);
  const retryFailed = () => { setLoaded((now) => Object.fromEntries(Object.entries(now).filter(([, v]) => v !== "error"))); setRetry((n) => n + 1); };

  return <Modal open onClose={onClose} title="Compare runs" icon={<Icon name={CONCEPT_ICON.runs} />} wide className="run-stats-popup compare-runs-popup">
    <div className="compare-runs">
      <fieldset className="compare-runs-picker">
        <legend>Pick {MIN_COMPARED} to {MAX_COMPARED} runs ({picked.length} picked)</legend>
        {tags.length > 0 && <label className="compare-runs-tag">Tag
          <select value={tag ?? ""} onChange={(e) => setTag(e.target.value || null)}>
            <option value="">All runs</option>
            {tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select></label>}
        {listed.map((r) => <label key={r.id} className={picked.includes(r.id) ? "is-picked" : undefined}>
          <input type="checkbox" checked={picked.includes(r.id)} disabled={!picked.includes(r.id) && picked.length >= MAX_COMPARED} onChange={() => toggle(r.id)} />
          <span>{r.name}</span><small>{plural(r.battle_count, "battle")}</small></label>)}
      </fieldset>
      {failed ? <div className="run-stats-state" role="alert"><Icon name={CONCEPT_ICON.warning} /><h3>A run's battles could not be loaded</h3>
        <button type="button" className="btn" onClick={retryFailed}>Try again</button></div>
        : chosen.length < MIN_COMPARED ? <div className="run-stats-state" role="status"><Icon name={CONCEPT_ICON.runs} /><h3>Pick at least {MIN_COMPARED} runs</h3><p>They will be lined up here, chapter by chapter.</p></div>
        : !comparison ? <div className="run-stats-loading" role="status" aria-busy="true"><span>Loading runs…</span></div>
        : <Result runs={chosen} comparison={comparison} />}
    </div>
  </Modal>;
}

export function Result({ runs, comparison }: { runs: RunSummary[]; comparison: ReturnType<typeof compareRuns> }) {
  const { totals, top, chapters } = comparison;
  const rows: { label: string; value: (t: typeof totals[number]) => string }[] = [
    { label: "Battles", value: (t) => String(t.battles) },
    { label: "Time in battle", value: (t) => clock(t.seconds) },
    { label: "Turns", value: (t) => show("turns", t.turns) },
    { label: "Units lost", value: (t) => String(t.losses) },
    { label: "Level-ups", value: (t) => String(t.level_ups) },
    { label: "Flawless battles", value: (t) => String(t.flawless) },
  ];
  return <div className="compare-runs-result">
    <section aria-labelledby="compare-totals"><h3 id="compare-totals">Run totals</h3>
      <div className="run-stats-table-scroll" tabIndex={0} role="region" aria-label="Run totals, scroll for more">
        <table className="run-stats-table compare-table compare-totals"><thead><tr><th scope="col">Whole run</th>{runs.map((r) => <th scope="col" key={r.id}>{r.name}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{totals.map((t, i) => <td key={runs[i].id}>{row.value(t)}</td>)}</tr>)}</tbody></table>
      </div></section>
    <section aria-labelledby="compare-top"><h3 id="compare-top">Top units by score</h3>
      <div className="compare-top">{runs.map((r, i) => <div key={r.id}><h4>{r.name}</h4>
        {top[i].length ? <ol>{top[i].map((u) => <li key={u.key}><span><CharNameLink name={u.name} /></span><b>{u.score}</b></li>)}</ol> : <p className="muted small">No scores yet.</p>}</div>)}</div></section>
    <section aria-labelledby="compare-chapters"><h3 id="compare-chapters">Chapter by chapter</h3>
      {!chapters.length ? <p className="muted">None of these runs has a recorded battle yet.</p> : <>
        <p className="muted small">The better figure in each chapter is marked; less is better. Battles the runs don't share are listed by name.</p>
        <div className="run-stats-table-scroll" tabIndex={0} role="region" aria-label="Chapter by chapter, scroll for more rows and columns">
          <table className="run-stats-table compare-table compare-chapters">
            <thead><tr><th scope="col" rowSpan={2}>Battle</th>{runs.map((r) => <th scope="colgroup" colSpan={FIGURES.length} key={r.id} className="compare-run-head">{r.name}</th>)}</tr>
              <tr>{runs.flatMap((r) => FIGURES.map((f) => <th scope="col" key={`${r.id}-${f.key}`} title={"hint" in f ? f.hint : undefined} className={f.key === "turns" ? "compare-run-start" : undefined}>{f.label}</th>))}</tr></thead>
            <tbody>{chapters.map((c) => <tr key={c.key}><th scope="row">{c.title}</th>
              {c.cells.flatMap((cell, i) => FIGURES.map((f) => {
                const best = c.best[f.key][i];
                return <td key={`${runs[i].id}-${f.key}`} className={`${f.key === "turns" ? "compare-run-start " : ""}${best ? "is-best" : ""}`}>
                  {cell ? <>{show(f.key, cell[f.key])}{best && <span className="sr-only"> (best)</span>}</> : <span className="run-stats-unknown" title="Not in this run" aria-label="Not in this run">—</span>}</td>;
              }))}</tr>)}</tbody>
          </table>
        </div></>}
    </section>
  </div>;
}
