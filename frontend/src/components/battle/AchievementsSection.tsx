/**
 * History's Achievements section (#566): goals the run reaches on its own (runAchievements.ts), earned with the battle
 * that earned them, which opens it, and the open ones with how far they've got. Nothing to set up.
 */
import { useMemo } from "react";
import type { Battle, Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { Section } from "../layout";
import { runAchievements } from "./runAchievements";
import { runChronicle } from "./runChronicle";
import { battleName } from "./scenarios";
import "./achievements.css";

const isChapter = (b: Battle) => battleName(b).kind === "mission";

export function AchievementsSection({ battles, units, onOpen }: { battles: Battle[]; units: Unit[]; onOpen: (battleId: string) => void }) {
  const list = useMemo(() => runAchievements(runChronicle(battles, units, battleName), isChapter), [battles, units]);
  if (!battles.some((b) => b.ended_at && !b.active)) return null;
  const earned = list.filter((a) => a.earned);
  return (
    <Section title="Achievements" icon={CONCEPT_ICON.star} summary={<span className="muted small">{earned.length} of {list.length} earned</span>}>
      <ul className="achievements">
        {list.map((a) => (
          <li key={a.id} className={`achievement${a.earned ? " earned" : ""}`}>
            <span className="achievement-mark" aria-hidden="true"><Icon name={CONCEPT_ICON.star} /></span>
            <span className="achievement-body">
              <b>{a.title}</b>
              <span className="muted small">{a.goal}</span>
              {a.earned ? (
                <button type="button" className="link-btn small" onClick={() => onOpen(a.earned!.id)} title="Open this battle">
                  Earned in {battleName(a.earned).title}, {new Date(a.earned.started_at).toLocaleDateString()}
                </button>
              ) : (
                <span className="small achievement-open">Not yet{a.progress ? `: ${a.progress}` : ""}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
