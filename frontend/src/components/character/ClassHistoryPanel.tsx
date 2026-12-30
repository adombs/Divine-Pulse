/** The Roster unit card's class history, under Class Mastery: each class the unit was in over the run, the battles it
 * spans and how many they fought in it (classHistory.ts). A battle's name opens it. Nothing before their first battle. */
import "./class-history.css";
import { useMemo } from "react";
import type { Battle } from "../../api";
import { plural } from "../../format";
import { useNav } from "../../nav";
import { useReference } from "../../reference/types";
import { ClassLink } from "../Links";
import { TierIcon } from "../reference/TierIcon";
import { battleName } from "../battle/scenarios";
import { classHistory } from "./classHistory";

export function ClassHistoryPanel({ unitKey, battles }: { unitKey: string; battles: Battle[] | null }) {
  const stints = useMemo(() => (battles ? classHistory(battles, unitKey) : []), [battles, unitKey]);
  const ref = useReference();
  const nav = useNav();
  if (!stints.length) return null;
  const open = (b: Battle) => (
    <button type="button" className="ref-link" onClick={() => nav.go({ page: "battle", id: b.id })}>{battleName(b).title}</button>
  );
  return (
    <>
      <h4 className="sub-title">Class history</h4>
      <ol className="item-list class-history">
        {stints.map((s) => {
          const tier = ref?.classes.find((c) => c.name === s.className)?.tier;
          return (
            <li key={s.first.id}>
              <span className="ch-class">{tier && <TierIcon tier={tier} size={22} decorative />}<ClassLink name={s.className} /></span>
              <span className="rank">{plural(s.battles, "battle")}</span>
              <span className="ch-span">{open(s.first)}{s.last.id !== s.first.id && <> to {open(s.last)}</>}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
