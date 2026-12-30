/**
 * What the Roster's windows (Before battle, Team plan, Compare units, Recruitment, Armory, Fallen) share, so they read
 * as one family: a table of row cards like the Roster's own, a unit as face, name and class, and one sentence when
 * there is nothing to list. The look is in roster-windows.css.
 */
import "./roster-windows.css";
import type { ReactNode } from "react";
import type { Unit } from "../api";
import { UnitLink } from "./Links";
import { Portrait } from "./ui";

/** A window's table. `className` adds the window's own column widths. */
export function WindowTable({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  return <table className={`units window-table${className ? ` ${className}` : ""}`} aria-label={label}>{children}</table>;
}

/** A heading row over a group of rows ("Swords"). */
export function GroupRow({ columns, children }: { columns: number; children: ReactNode }) {
  return <tr className="window-group"><th colSpan={columns} scope="rowgroup">{children}</th></tr>;
}

/** A unit in a window's table: its face, its name (opening it on the Roster, unless the row does something else) and a line under it. */
export function UnitCell({ unit, part2, sub, link = true }: { unit: Unit; part2: boolean; sub?: ReactNode; link?: boolean }) {
  return (
    <span className="who">
      <Portrait unit={unit} part2={part2} size={36} />
      <span className="who-text">
        <span className="who-name">{link ? <UnitLink unitKey={unit.key} name={unit.name} /> : unit.name}</span>
        {sub && <span className="who-class">{sub}</span>}
      </span>
    </span>
  );
}

/** The window's one line when it has nothing to list. */
export function WindowEmpty({ children }: { children: ReactNode }) {
  return <p className="window-empty" role="status">{children}</p>;
}
