/** The Roster unit card's Since the last battle: what the monastery month changed (sinceLastBattle.ts), a row each.
 * Not there at all when nothing changed, or when the last battle kept no roster. */
import "./since-last-battle.css";
import { useMemo, type ReactNode } from "react";
import { LABELS, type Battle, type Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { ItemIcon } from "../../reference/icons";
import { SKILL_LABEL } from "../../reference/types";
import { Icon } from "../Icon";
import { ClassLink, ItemLink } from "../Links";
import { RankIcon } from "../RankIcon";
import { SkillIcon } from "../SkillIcon";
import { Section } from "../layout";
import { lastBattleWithRoster, sinceLastBattle, type SinceLastBattle } from "./sinceLastBattle";

function rowsOf(s: SinceLastBattle): { icon: ReactNode; what: ReactNode; change: ReactNode }[] {
  if (s.joined) return [{ icon: <Icon name={CONCEPT_ICON.joined} />, what: "Joined the army", change: null }];
  const to = <Icon name={CONCEPT_ICON.go} className="slb-to" />;
  return [
    ...s.skills.map((r) => ({ icon: <SkillIcon skill={r.skill} />, what: SKILL_LABEL[r.skill], change: <><RankIcon rank={r.from} />{to}<RankIcon rank={r.to} /></> })),
    ...(s.cls ? [{ icon: <Icon name={CONCEPT_ICON.classes} />, what: "Class", change: <><ClassLink name={s.cls.from} />{to}<ClassLink name={s.cls.to} /></> }] : []),
    ...s.mastered.map((c) => ({ icon: <Icon name={CONCEPT_ICON.mastery} />, what: <ClassLink name={c} />, change: "Mastered" })),
    ...s.outside.map((o) => ({ icon: <Icon name={CONCEPT_ICON.growth} />, what: LABELS[o.key], change: `+${o.delta}` })),
    ...s.gained.map((n) => ({ icon: <ItemIcon name={n} />, what: <ItemLink name={n} />, change: "New" })),
    ...s.gone.map((n) => ({ icon: <ItemIcon name={n} />, what: <ItemLink name={n} />, change: "Gone" })),
  ];
}

export function SinceLastBattlePanel({ unit, battles }: { unit: Unit; battles: Battle[] | null }) {
  const since = useMemo(() => (battles ? sinceLastBattle(unit, lastBattleWithRoster(battles)) : null), [unit, battles]);
  if (!since) return null;
  return (
    <Section title="Since the last battle" icon={CONCEPT_ICON.month}>
      <ul className="item-list since-last-battle">
        {rowsOf(since).map((r, i) => (
          <li key={i}>
            <span><span className="slb-icon">{r.icon}</span>{r.what}</span>
            <span className="rank">{r.change}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
