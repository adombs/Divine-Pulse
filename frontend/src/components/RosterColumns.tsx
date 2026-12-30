import { CONCEPT_ICON } from "../icons/concepts";
import { Dropdown } from "./common";
import { Icon } from "./Icon";

interface Props<K extends string> {
  /** Every column the run's game has. */
  columns: readonly { key: K; label: string }[];
  /** The ones in the table now: those not hidden, and Luck while its filter is on. */
  shown: readonly { key: K }[];
  /** The ones the player hid. */
  hidden: readonly K[];
  onToggle: (key: K) => void;
}

/** The Roster's Columns menu: which figures its table shows. */
export function RosterColumns<K extends string>({ columns, shown, hidden, onToggle }: Props<K>) {
  const left = columns.filter((c) => !hidden.includes(c.key)).length;
  return (
    <Dropdown label="Columns" icon={<Icon name={CONCEPT_ICON.columns} />} iconOnly className="columns-menu">
      <div className="roster-columns" role="group" aria-label="Columns to show">
        {columns.map((c) => {
          const on = shown.some((s) => s.key === c.key);
          const fixed = !on ? undefined : hidden.includes(c.key) ? "Shown while the luck filter is on" : left === 1 ? "At least one column stays" : undefined;
          return (
            <label key={c.key} title={fixed}>
              <input type="checkbox" checked={on} disabled={!!fixed} onChange={() => onToggle(c.key)} /> {c.label}
            </label>
          );
        })}
      </div>
    </Dropdown>
  );
}
