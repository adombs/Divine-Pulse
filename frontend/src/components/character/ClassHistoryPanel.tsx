/** The Roster unit card's Class history: each class the unit was in over the run, from which battle to which, and how
 * many battles they fought in it (classHistory.ts). A battle's name opens it. */
import "./class-history.css";
import { useMemo } from "react";
import type { Battle } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { plural } from "../../format";
import { useNav } from "../../nav";
import { ClassLink } from "../Links";
import { Section } from "../layout";
import { battleName } from "../battle/scenarios";
import { classHistory } from "./classHistory";

export function ClassHistoryPanel({ unitKey, battles }: { unitKey: string; battles: Battle[] | null }) {
  const stints = useMemo(() => (battles ? classHistory(battles, unitKey) : null), [battles, unitKey]);
  const nav = useNav();
  const open = (b: Battle) => (
    <button type="button" className="link-btn" onClick={() => nav.go({ page: "battle", id: b.id })}>{battleName(b).title}</button>
  );
  const summary = stints === null ? "Not read yet" : stints.length ? plural(stints.length, "class", "classes") : "No battles yet";
  return (
    <Section title="Class history" icon={CONCEPT_ICON.classes} summary={summary}>
      {!stints?.length ? (
        <p className="muted">{stints === null ? "Reading the run's battles…" : "Their classes show here once they've been in a finished battle."}</p>
      ) : (
        <ol className="class-history">
          {stints.map((s) => (
            <li key={`${s.className}-${s.first.id}`}>
              <span className="ch-class"><ClassLink name={s.className} /></span>
              <span className="ch-span">
                {open(s.first)}
                {s.last.id !== s.first.id && <> to {open(s.last)}</>}
              </span>
              <span className="muted small">{plural(s.battles, "battle")}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small">Class changes at the monastery show at the next battle they were in.</p>
    </Section>
  );
}
