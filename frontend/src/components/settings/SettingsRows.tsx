/** Groups and rows: the frame every Settings section is laid out in (settings.css). */
import { ReactNode } from "react";

/** A group of settings under a small title, in one framed panel. */
export function Group({ title, right, note, children }: { title: string; right?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-group" aria-label={title}>
      <header className="set-group-head">
        <h3>{title}</h3>
        {right && <div className="set-group-right">{right}</div>}
      </header>
      {note && <p className="set-group-note">{note}</p>}
      <div className="set-rows">{children}</div>
    </section>
  );
}

/**
 * One setting: its name and what it does on the left, the control on the right (below, when `wide`). `htmlFor` ties
 * the name to an input.
 */
export function Row({ label, hint, htmlFor, error, wide, children }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`set-row${wide ? " wide" : ""}${error ? " invalid" : ""}`}>
      <div className="set-text">
        {htmlFor ? <label className="set-label" htmlFor={htmlFor}>{label}</label> : <span className="set-label">{label}</span>}
        {hint && <span className="set-hint">{hint}</span>}
        {error && <span className="set-error" role="alert">{error}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}
