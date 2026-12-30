/** Who in the loaded run has an Archive entry (archiveRun.ts): the names, and the tables' This run cell. */
import { Fragment, useState } from "react";
import type { Unit } from "../../api";
import { UnitLink } from "../Links";

/** How many names a This run cell shows before "+3". */
const SHOWN = 2;

/** The names, each opening its unit on the Roster. */
export function RunNames({ who }: { who: readonly Unit[] }) {
  return <span>{who.map((u, i) => <Fragment key={u.key}>{i > 0 && ", "}<UnitLink unitKey={u.key} name={u.name} /></Fragment>)}</span>;
}

/**
 * A table's This run cell: the first names, then how many more; "—" for nobody. `linked` is for rows that don't open:
 * the names link to the Roster and the rest open in place. In a row that opens, the opened row has them all.
 */
export function RunWhoCell({ who, title, linked }: { who: readonly Unit[] | undefined; title?: string; linked?: boolean }) {
  const [all, setAll] = useState(false);
  if (!who?.length) return <td className="left run-cell"><span className="muted">—</span></td>;
  const shown = all ? who : who.slice(0, SHOWN);
  const more = who.length - shown.length;
  return (
    <td className={`left run-cell${all ? " all" : ""}`} title={title ?? (more ? who.map((u) => u.name).join(", ") : undefined)}>
      {linked ? <RunNames who={shown} /> : shown.map((u) => u.name).join(", ")}
      {more > 0 && (linked
        ? <button type="button" className="link-btn run-more" aria-label={`Show ${more} more`} onClick={(e) => { e.stopPropagation(); setAll(true); }}>+{more}</button>
        : <span className="muted run-more">+{more}</span>)}
    </td>
  );
}
