/** The Roster unit card's Since the last battle: what the monastery week changed (sinceLastBattle.ts), one line
 * folded, a line each open. Nothing when nothing changed, or when the last battle kept no roster. */
import "./since-last-battle.css";
import { useMemo } from "react";
import type { Battle, Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { useNav } from "../../nav";
import { Section } from "../layout";
import { battleName } from "../battle/scenarios";
import { describeSince, lastBattleWithRoster, sinceLastBattle } from "./sinceLastBattle";

export function SinceLastBattlePanel({ unit, battles }: { unit: Unit; battles: Battle[] | null }) {
  const nav = useNav();
  const since = useMemo(() => (battles ? sinceLastBattle(unit, lastBattleWithRoster(battles)) : null), [unit, battles]);
  if (!since) return null;
  const parts = describeSince(since);
  return (
    <Section title="Since the last battle" icon={CONCEPT_ICON.history} summary={parts.join(" · ")}>
      <ul className="since-last-battle">
        {parts.map((p) => <li key={p}>{p[0].toUpperCase() + p.slice(1)}</li>)}
      </ul>
      <p className="muted small">
        Against the army as it stood when{" "}
        <button type="button" className="link-btn" onClick={() => nav.go({ page: "battle", id: since.battle.id })}>{battleName(since.battle).title}</button>
        {" "}started. Stat gains from that battle's level-ups aren't counted.
      </p>
    </Section>
  );
}
