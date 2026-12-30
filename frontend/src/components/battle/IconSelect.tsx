/** A menu as small as an icon button: the icon says what it is about, and a native select lies over it (so the keyboard,
 * the option groups and the system's own list work as in any other). For control rows with no room for a picker's text. */
import type { ReactNode } from "react";
import { Icon, type IconName } from "../Icon";
import "./icon-select.css";

export function IconSelect({ icon, label, value, onChange, disabled, className, children }: {
  icon: IconName;
  /** What it does, on hover and to screen readers. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`btn small icon-only icon-select${disabled ? " disabled" : ""}${className ? ` ${className}` : ""}`} title={label}>
      <Icon name={icon} />
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </span>
  );
}
