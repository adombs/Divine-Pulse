/**
 * The Archive's Compare weapons and Compare battalions windows: two to four side by side, the best figure in each row
 * marked (not by colour alone), what each does, and who in the run has it or the rank for it. The arithmetic is in
 * gearComparison.ts; the table and look are Compare units' (compare-units.css).
 */
import "../compare-units.css";
import "./compare-gear.css";
import { Fragment, type ReactNode } from "react";
import type { Unit } from "../../api";
import { carriersByName, carrierUses, leadersByBattalion } from "../../archiveRun";
import { battalionPick, compareBattalions, compareWeapons, haveRankFor } from "../../gearComparison";
import { CONCEPT_ICON } from "../../icons/concepts";
import { canLead } from "../../reference/battalionAuthority";
import { ItemIcon } from "../../reference/icons";
import type { Battalion, ReferenceItem } from "../../reference/types";
import { MAX_COMPARED, type CompareSection } from "../../unitComparison";
import { GambitAreaMap } from "../character/Battalion";
import { GameImage } from "../GameImage";
import { Icon } from "../Icon";
import { BattalionLink, GambitLink, ItemLink, LinkedDescription, UnitLink } from "../Links";
import { Modal } from "../Modal";
import { RankIcon } from "../RankIcon";
import { GroupRow, WindowEmpty, WindowTable } from "../rosterWindowParts";
import type { Comparing } from "./compareControls";
import { RunNames } from "./RunWho";

interface Column {
  pick: string;
  name: string;
  icon: ReactNode;
  link: ReactNode;
  sub: string;
}

interface TextRow {
  label: string;
  title?: string;
  cells: ReactNode[];
}

const none = <span className="muted">—</span>;
const names = (who: readonly Unit[] | null | undefined, nobody = "Nobody") => (who === null ? none : who?.length ? <RunNames who={who} /> : <span className="muted">{nobody}</span>);
const reach = (range: [number, number] | undefined) => (range ? (range[0] === range[1] ? String(range[0]) : `${range[0]}–${range[1]}`) : none);

/** The window both kinds share: a column each, their figures, then rows of words. */
function GearWindow({ comparing, one, many, columns, options, sections, texts }: {
  comparing: Comparing;
  one: string;
  many: string;
  columns: Column[];
  options: { pick: string; label: string }[];
  sections: CompareSection[];
  texts: { title: string; rows: TextRow[] }[];
}) {
  // Always room for four, as in Compare classes: a place nobody fills asks for one, so the figures don't move.
  const free = Array.from({ length: MAX_COMPARED - columns.length }, (_, i) => i);
  const rest = free.length > 0 && <td colSpan={free.length} />;
  const others = options.filter((o) => !comparing.picks.includes(o.pick));
  return (
    <Modal open onClose={comparing.close} title={`Compare ${many}`} wide className="compare-units compare-gear">
      <WindowTable className="compare-units-table" label={`Compare ${many}`}>
        <thead>
          <tr>
            <th className="left" scope="col"><span className="sr-only">Figure</span></th>
            {columns.map((c) => (
              <th key={c.pick} scope="col" className="left">
                <span className="compare-units-who">
                  <span className="who">
                    {c.icon}
                    <span className="who-text">
                      <span className="who-name">{c.link}</span>
                      {c.sub && <span className="who-class">{c.sub}</span>}
                    </span>
                  </span>
                  <button type="button" className="icon-btn" aria-label={`Stop comparing ${c.name}`} title={`Stop comparing ${c.name}`} onClick={() => comparing.toggle(c.pick)}><Icon name={CONCEPT_ICON.close} /></button>
                </span>
              </th>
            ))}
            {free.map((i) => (
              <th key={`free-${i}`} scope="col" className="left">
                {i === 0 && others.length > 0 && (
                  <select aria-label={`Add a ${one}`} value="" onChange={(e) => e.target.value && comparing.toggle(e.target.value)}>
                    <option value="">Add a {one}…</option>
                    {others.map((o) => <option key={o.pick} value={o.pick}>{o.label}</option>)}
                  </select>
                )}
              </th>
            ))}
          </tr>
        </thead>
        {columns.length > 0 && sections.map((section) => (
          <tbody key={section.id}>
            <GroupRow columns={MAX_COMPARED + 1}>{section.title}</GroupRow>
            {section.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="left" title={row.title}>{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={columns[i].pick} className={`num${row.best[i] ? " best" : ""}`}>
                    {cell.value === null ? none : cell.text ?? cell.value}
                    {row.best[i] && <span className="sr-only"> (best)</span>}
                  </td>
                ))}
                {rest}
              </tr>
            ))}
          </tbody>
        ))}
        {columns.length > 0 && texts.map((group) => (
          <tbody key={group.title}>
            <GroupRow columns={MAX_COMPARED + 1}>{group.title}</GroupRow>
            {group.rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="left" title={row.title}>{row.label}</th>
                {row.cells.map((cell, i) => <td key={columns[i].pick} className="compare-gear-text">{cell}</td>)}
                {rest}
              </tr>
            ))}
          </tbody>
        ))}
      </WindowTable>
      {!columns.length && <WindowEmpty>Add two {many} above, or tick them in the table, to see them side by side.</WindowEmpty>}
    </Modal>
  );
}

/** `weapons`: all of them, in the picker's order. */
export function CompareWeaponsWindow({ comparing, weapons, units }: { comparing: Comparing; weapons: ReferenceItem[]; units: Unit[] }) {
  const picked = comparing.picks.map((n) => weapons.find((w) => w.name === n)).filter((w): w is ReferenceItem => !!w);
  const carried = carriersByName(units);
  return (
    <GearWindow
      comparing={comparing}
      one="weapon"
      many="weapons"
      columns={picked.map((w) => ({ pick: w.name, name: w.name, icon: <ItemIcon name={w.name} />, link: <ItemLink name={w.name} />, sub: w.weapon_type ?? "Other" }))}
      options={weapons.map((w) => ({ pick: w.name, label: `${w.name} (${w.weapon_type ?? "Other"}${w.rank ? ` ${w.rank}` : ""})` }))}
      sections={compareWeapons(picked)}
      texts={[
        { title: "What it takes and does", rows: [
          { label: "Rank needed", cells: picked.map((w) => (w.rank ? <RankIcon rank={w.rank} /> : none)) },
          { label: "Range", cells: picked.map((w) => w.range || none) },
          { label: "Effect", cells: picked.map((w) => (w.effect || w.description ? <LinkedDescription text={(w.effect || w.description)!} /> : none)) },
        ] },
        ...(units.length ? [{ title: "This run", rows: [
          ...(units.some((u) => u.inventory) ? [{ label: "Carried by", title: "As the game was last read", cells: picked.map((w) => {
            const who = carried.get(w.name);
            if (!who) return <span className="muted">Nobody</span>;
            return who.map((c, i) => <Fragment key={`${c.unit.key}-${i}`}>{i > 0 && ", "}<UnitLink unitKey={c.unit.key} name={c.unit.name} />{carrierUses(c) && <span className="muted"> ({carrierUses(c)})</span>}</Fragment>);
          }) }] : []),
          { label: "Has the rank", title: "Their weapon rank is high enough; their class may still not use this weapon", cells: picked.map((w) => names(haveRankFor(units, w), "Nobody yet")) },
        ] }] : []),
      ]}
    />
  );
}

/** `battalions`: all that can be picked, in the picker's order. */
export function CompareBattalionsWindow({ comparing, battalions, units }: { comparing: Comparing; battalions: Battalion[]; units: Unit[] }) {
  const picked = comparing.picks.map((p) => battalions.find((b) => battalionPick(b) === p)).filter((b): b is Battalion => !!b);
  const led = leadersByBattalion(units);
  // The run knows a battalion by name only: with a name two share, who leads which can't be told.
  const shared = (b: Battalion) => battalions.some((other) => other !== b && other.name === b.name);
  return (
    <GearWindow
      comparing={comparing}
      one="battalion"
      many="battalions"
      columns={picked.map((b) => ({
        pick: battalionPick(b), name: b.name,
        icon: b.icon ? <GameImage imported={b.icon} className="bp-icon sm" alt="" /> : null,
        link: shared(b) ? b.name : <BattalionLink name={b.name} />,
        sub: b.authority ? `Authority ${b.authority}` : "",
      }))}
      options={battalions.map((b) => ({ pick: battalionPick(b), label: b.authority ? `${b.name} (${b.authority})` : b.name }))}
      sections={compareBattalions(picked)}
      texts={[
        { title: "What the gambit does", rows: [
          { label: "Gambit", cells: picked.map((b) => (b.gambit ? <GambitLink name={b.gambit.name} battalion={shared(b) ? null : b.name} /> : none)) },
          { label: "Range", cells: picked.map((b) => reach(b.gambit?.range)) },
          { label: "Effect", cells: picked.map((b) => b.gambit?.description || none) },
          { label: "Target area", cells: picked.map((b) => (b.gambit?.area ? <GambitAreaMap area={b.gambit.area} name={b.gambit.name} /> : none)) },
        ] },
        ...(units.length ? [{ title: "This run", rows: [
          { label: "Led by", title: "As the game was last read", cells: picked.map((b) => names(led.get(b.name))) },
          // Imports read before the rank was kept have none to go by.
          ...(picked.some((b) => b.authority) ? [{ label: "Can lead", title: "Their Authority rank is high enough", cells: picked.map((b) => (b.authority ? names(canLead(units, b.authority), "Nobody yet") : none)) }] : []),
        ] }] : []),
      ]}
    />
  );
}
