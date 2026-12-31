/**
 * The Archive's Compare classes panel: two to four classes side by side, with all three stat views at once (the best
 * figure in each row marked, not by colour alone), what each asks for, what it teaches, and who in the run could take
 * it now. Opened from the Classes table's Compare ticks or a class card's Compare button; the arithmetic is in
 * classComparison.ts, and the table and look are Compare units' (rosterWindowParts.tsx, compare-units.css).
 */
import { CONCEPT_ICON } from "../../icons/concepts";
import "../compare-units.css";
import { Fragment, useMemo, type ReactNode } from "react";
import type { Unit } from "../../api";
import { classTakers, lastLevels } from "../../classTakers";
import { compareClasses, MAX_COMPARED, togglePick } from "../../classComparison";
import { characterKeyOfUnit } from "../../portraits";
import { useRunBattles } from "../../runBattles";
import { GameClass, ReferenceData, SKILL_LABEL } from "../../reference/types";
import { Icon } from "../Icon";
import { AbilityLink, ArtLink, ClassLink, UnitLink } from "../Links";
import { Modal } from "../Modal";
import { GroupRow, WindowEmpty, WindowTable } from "../rosterWindowParts";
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
  // Always room for four, as in Compare units: a place nobody fills asks for a class, so the figures don't move.
  const free = Array.from({ length: MAX_COMPARED - picked.length }, (_, i) => i);
  const rest = free.length > 0 && <td colSpan={free.length} />;
  const textRow = (label: string, cell: (c: GameClass, i: number) => ReactNode, title?: string) => (
    <tr>
      <th scope="row" className="left" title={title}>{label}</th>
      {picked.map((c, i) => <td key={c.name} className="compare-classes-text">{cell(c, i)}</td>)}
      {rest}
    </tr>
  );

  return (
    <Modal open onClose={onClose} title="Compare classes" wide className="compare-units compare-classes">
      <WindowTable className="compare-units-table" label="Compare classes">
        <thead>
          <tr>
            <th className="left" scope="col"><span className="sr-only">Figure</span></th>
            {picked.map((c) => (
              <th key={c.name} scope="col" className="left">
                <span className="compare-units-who">
                  <span className="who">
                    <ClassSprite c={c} index={sprites} units={units} data={data} size={36} />
                    <span className="who-text">
                      <span className="who-name"><ClassLink name={c.name} /></span>
                      <span className="who-class">{c.tier}{c.level ? ` · Lv ${c.level}` : ""} · {c.types.join(", ")}</span>
                    </span>
                  </span>
                  <button type="button" className="icon-btn" aria-label={`Stop comparing ${c.name}`} title={`Stop comparing ${c.name}`} onClick={() => setPicks(togglePick(picks, c.name))}><Icon name={CONCEPT_ICON.close} /></button>
                </span>
              </th>
            ))}
            {free.map((i) => (
              <th key={`free-${i}`} scope="col" className="left">
                {i === 0 && others.length > 0 && (
                  <select aria-label="Add a class" value="" onChange={(e) => e.target.value && setPicks(togglePick(picks, e.target.value))}>
                    <option value="">Add a class…</option>
                    {others.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.tier})</option>)}
                  </select>
                )}
              </th>
            ))}
          </tr>
        </thead>
        {picked.length > 0 && sections.map((section) => (
          <tbody key={section.id}>
            <GroupRow columns={MAX_COMPARED + 1}>{section.title}</GroupRow>
            {section.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="left" title={row.title}>{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={picked[i].name} className={`num${row.best[i] ? " best" : ""}`} title={cell.title}>
                    {cell.text}
                    {row.best[i] && <span className="sr-only"> (best)</span>}
                  </td>
                ))}
                {rest}
              </tr>
            ))}
          </tbody>
        ))}
        {picked.length > 0 && (
          <tbody>
            <GroupRow columns={MAX_COMPARED + 1}>What it takes and teaches</GroupRow>
            {textRow("Requires", (c) => <>{requirementText(c)}{c.gender ? ` (${c.gender.toLowerCase()} only)` : ""}</>)}
            {textRow("Abilities", (c) => list(c.abilities, (a) => <AbilityLink name={a} />, (a) => a))}
            {textRow("Mastery", (c) => (
              <>
                {!c.mastery_ability && !c.mastery_art && <span className="muted">—</span>}
                {c.mastery_ability && <AbilityLink name={c.mastery_ability} />}
                {c.mastery_ability && c.mastery_art && ", "}
                {c.mastery_art && <ArtLink name={c.mastery_art} />}
              </>
            ), "What mastering the class teaches for good")}
          </tbody>
        )}
        {picked.length > 0 && takers && (
          <tbody>
            <GroupRow columns={MAX_COMPARED + 1}>
              This run
              {read.state === "loading" && <span className="compare-units-as">Reading the run's battles…</span>}
              {read.state === "error" && <span className="compare-units-as">Levels couldn't be read, so only skill ranks are checked</span>}
            </GroupRow>
            {read.state !== "loading" && (
              <>
                {textRow("Ready now", (_, i) => list(takers[i].ready, (u) => <UnitLink unitKey={u.unit.key} name={u.unit.name} />, (u) => u.unit.key), "Could take the exam today")}
                {textRow("One step short", (_, i) => list(takers[i].short, (u) => <UnitLink unitKey={u.unit.key} name={u.unit.name} />, (u) => u.unit.key), "One skill rank or the level away")}
                {textRow("In it or mastered", (_, i) => list(takers[i].has, (h) => <><UnitLink unitKey={h.unit.key} name={h.unit.name} />{h.mastered ? " (mastered)" : ""}</>, (h) => h.unit.key))}
              </>
            )}
          </tbody>
        )}
      </WindowTable>
      {!picked.length && <WindowEmpty>Add two classes above, or tick them in the Classes table, to see them side by side.</WindowEmpty>}
    </Modal>
  );
}
