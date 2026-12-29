/**
 * The Archive's Compare classes panel: two to four classes side by side, with all three stat views at once (the best
 * figure in each row marked, not by colour alone), what each asks for, what it teaches, and who in the run could take
 * it now. Opened from the Classes table's Compare ticks or a class card's Compare button; the arithmetic is in
 * classComparison.ts, the look shared with Compare units (compare-units.css).
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "../compare-units.css";
import { Fragment, useMemo, type ReactNode } from "react";
import type { Unit } from "../../api";
import { classTakers, lastLevels } from "../../classTakers";
import { compareClasses, MAX_COMPARED, MIN_COMPARED, togglePick } from "../../classComparison";
import { characterKeyOfUnit } from "../../portraits";
import { useRunBattles } from "../../runBattles";
import { GameClass, ReferenceData, SKILL_LABEL } from "../../reference/types";
import { Icon, IconButton } from "../Icon";
import { AbilityLink, ArtLink, ClassLink, UnitLink } from "../Links";
import { Modal } from "../Modal";
import { useSprites } from "../battle/mapIcons";
import { ClassSprite } from "./ClassCard";

interface Props {
  /** The picked classes' names, in the order picked. */
  picks: string[];
  setPicks: (next: string[]) => void;
  /** The classes that can be picked (story classes only once shown), in the table's order. */
  classes: GameClass[];
  data: ReferenceData;
  units: Unit[];
  runId: string | null;
  battleVersion: number;
  onClose: () => void;
}

function requirementText(c: GameClass): string {
  if (!c.requirements.length) return c.restriction || "Nothing";
  return c.requirements.map((r) => `${SKILL_LABEL[r.skill]} ${r.rank}`).join(c.requirement_any ? " or " : ", ");
}

function list<T>(items: T[], show: (item: T) => ReactNode, key: (item: T) => string) {
  if (!items.length) return <span className="muted">—</span>;
  return items.map((item, i) => <Fragment key={key(item)}>{i > 0 && ", "}{show(item)}</Fragment>);
}

export function CompareClassesWindow({ picks, setPicks, classes, data, units, runId, battleVersion, onClose }: Props) {
  const picked = picks.map((n) => classes.find((c) => c.name === n)).filter((c): c is GameClass => !!c);
  // Keyed by the picked names: `picked` is a new array on every render.
  const pickedKey = picked.map((c) => c.name).join("\n");
  const sections = useMemo(() => compareClasses(picked), [pickedKey]);
  const read = useRunBattles(runId, battleVersion);
  const levels = useMemo(() => (read.state === "ready" ? lastLevels(read.battles) : null), [read]);
  const takers = useMemo(
    () =>
      runId
        ? picked.map((c) => classTakers(units, c, {
            characterKey: characterKeyOfUnit,
            character: (u) => data.characters.find((ch) => ch.key === characterKeyOfUnit(u)),
            levelOf: (u) => levels?.get(u.key),
          }))
        : null,
    [runId, units, pickedKey, data.characters, levels],
  );
  const sprites = useSprites();
  const others = classes.filter((c) => !picks.includes(c.name));
  const full = picks.length >= MAX_COMPARED;
  const cols = picked.length + 1;

  return (
    <Modal
      open
      onClose={onClose}
      title="Compare classes"
      icon={<Icon name={CONCEPT_ICON.compare} />}
      wide
      className="compare-units compare-classes"
      actions={
        <label className="compare-units-add">
          <span>Add a class</span>
          <select
            value=""
            disabled={full || !others.length}
            title={full ? `At most ${MAX_COMPARED} classes at once` : undefined}
            onChange={(e) => e.target.value && setPicks(togglePick(picks, e.target.value))}
          >
            <option value="">{full ? `${MAX_COMPARED} classes at most` : "Choose…"}</option>
            {others.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.tier})</option>)}
          </select>
        </label>
      }
    >
      {picked.length < MIN_COMPARED && <p className="muted" role="status">Add {picked.length ? "another class" : "two classes"} to compare: tick them in the Classes table, or choose here.</p>}
      <div className="table-wrap">
        <table className="compare-units-table" style={{ ["--compared" as string]: picked.length }}>
          <thead>
            <tr>
              <th className="left" scope="col"><span className="sr-only">Figure</span></th>
              {picked.map((c) => (
                <th key={c.name} scope="col" className="compare-units-who">
                  <div className="compare-units-face">
                    <ClassSprite c={c} index={sprites} units={units} data={data} size={44} />
                    <IconButton icon={CONCEPT_ICON.close} label={`Stop comparing ${c.name}`} onClick={() => setPicks(togglePick(picks, c.name))} />
                  </div>
                  <b><ClassLink name={c.name} /></b>
                  <span className="muted small">{c.tier}{c.level ? ` · Lv ${c.level}` : ""} · {c.types.join(", ")}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((section) => (
              <Fragment key={section.id}>
                <tr className="compare-units-section">
                  <th colSpan={cols} scope="rowgroup">{section.title}</th>
                </tr>
                {section.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="left" title={row.title}>{row.label}</th>
                    {row.cells.map((cell, i) => (
                      <td key={picked[i].name} className={`num${row.best[i] ? " best" : ""}`} title={cell.title}>
                        {cell.text}
                        {row.best[i] && <span className="sr-only"> (best)</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr className="compare-units-section">
              <th colSpan={cols} scope="rowgroup">What it takes and teaches</th>
            </tr>
            <tr>
              <th scope="row" className="left">Requires</th>
              {picked.map((c) => <td key={c.name} className="compare-classes-text">{requirementText(c)}{c.gender ? ` (${c.gender.toLowerCase()} only)` : ""}</td>)}
            </tr>
            <tr>
              <th scope="row" className="left">Abilities</th>
              {picked.map((c) => <td key={c.name} className="compare-classes-text">{list(c.abilities, (a) => <AbilityLink name={a} />, (a) => a)}</td>)}
            </tr>
            <tr>
              <th scope="row" className="left" title="What mastering the class teaches for good">Mastery</th>
              {picked.map((c) => (
                <td key={c.name} className="compare-classes-text">
                  {!c.mastery_ability && !c.mastery_art && <span className="muted">—</span>}
                  {c.mastery_ability && <AbilityLink name={c.mastery_ability} />}
                  {c.mastery_ability && c.mastery_art && ", "}
                  {c.mastery_art && <ArtLink name={c.mastery_art} />}
                </td>
              ))}
            </tr>
            {takers && read.state === "loading" && (
              <tr className="compare-units-section">
                <th colSpan={cols} scope="rowgroup">This run<span className="muted small"> · reading the run's battles…</span></th>
              </tr>
            )}
            {takers && read.state !== "loading" && (
              <>
                <tr className="compare-units-section">
                  <th colSpan={cols} scope="rowgroup">
                    This run
                    {read.state === "error" && <span className="muted small"> · levels couldn't be read, so only skill ranks are checked</span>}
                  </th>
                </tr>
                <tr>
                  <th scope="row" className="left" title="Could take the exam today">Ready now</th>
                  {picked.map((c, i) => <td key={c.name} className="compare-classes-text">{list(takers[i].ready, (t) => <UnitLink unitKey={t.unit.key} name={t.unit.name} />, (t) => t.unit.key)}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="left" title="One skill rank or the level away">One step short</th>
                  {picked.map((c, i) => <td key={c.name} className="compare-classes-text">{list(takers[i].short, (t) => <UnitLink unitKey={t.unit.key} name={t.unit.name} />, (t) => t.unit.key)}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="left">In it or mastered</th>
                  {picked.map((c, i) => <td key={c.name} className="compare-classes-text">{list(takers[i].has, (h) => <><UnitLink unitKey={h.unit.key} name={h.unit.name} />{h.mastered ? " (mastered)" : ""}</>, (h) => h.unit.key)}</td>)}
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
