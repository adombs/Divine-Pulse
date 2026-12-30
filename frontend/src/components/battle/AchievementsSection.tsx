/**
 * History's Achievements tab (#566): goals the run reaches on its own (runAchievements.ts). The earned ones name the
 * battle that earned them, which opens it; the open ones show how far they've got. Nothing to set up.
 */
import { useMemo } from "react";
import type { Battle, Unit } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon, type IconName } from "../Icon";
import { EmptyState, Section } from "../layout";
import { runAchievements, type AchievementState } from "./runAchievements";
import { runChronicle } from "./runChronicle";
import { battleName } from "./scenarios";
import "./achievements.css";

const isChapter = (b: Battle) => battleName(b).kind === "mission";

const ICON: Record<string, IconName> = {
  flawless: CONCEPT_ICON.alive,
  "no-pulse": CONCEPT_ICON.pulse,
  "clean-sweep": CONCEPT_ICON.done,
  "one-unit-army": CONCEPT_ICON.attack,
  steady: CONCEPT_ICON.equipment,
  careful: CONCEPT_ICON.home,
  hundred: CONCEPT_ICON.defeat,
  army: CONCEPT_ICON.roster,
  mastery: CONCEPT_ICON.mastery,
  "level-20": CONCEPT_ICON.levelUp,
  "level-30": CONCEPT_ICON.critical,
};

export function AchievementsSection({ battles, units, onOpen }: { battles: Battle[]; units: Unit[]; onOpen: (battleId: string) => void }) {
  const list = useMemo(() => runAchievements(runChronicle(battles, units, battleName), isChapter), [battles, units]);
  if (!battles.some((b) => b.ended_at && !b.active))
    return <EmptyState title="No achievements yet">Each one is earned by the battles this run records.</EmptyState>;
  const earned = list.filter((a) => a.earned).sort((a, b) => a.earned!.started_at.localeCompare(b.earned!.started_at));
  const open = list.filter((a) => !a.earned);
  return (
    <>
      {earned.length > 0 && <Section title={`Earned (${earned.length})`}><Cards list={earned} onOpen={onOpen} /></Section>}
      {open.length > 0 && <Section title={`To Earn (${open.length})`}><Cards list={open} onOpen={onOpen} /></Section>}
    </>
  );
}

function Cards({ list, onOpen }: { list: AchievementState[]; onOpen: (battleId: string) => void }) {
  return (
    <ul className="achievements">
      {list.map((a) => (
        <li key={a.id} className={`achievement${a.earned ? " earned" : ""}`}>
          <span className="achievement-mark" aria-hidden="true"><Icon name={ICON[a.id] ?? CONCEPT_ICON.star} /></span>
          <b className="achievement-title">{a.title}</b>
          <span className="achievement-goal">{a.goal}</span>
          {a.earned && (
            <button type="button" className="link-btn achievement-foot" onClick={() => onOpen(a.earned!.id)} title="Open this battle">
              <span>{battleName(a.earned).title}</span>
              <time dateTime={a.earned.started_at}>{new Date(a.earned.started_at).toLocaleDateString()}</time>
            </button>
          )}
          {a.progress && (
            <span className="achievement-foot">
              <span className="meter achievement-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, (100 * a.progress.have) / a.progress.need)}%` }} /></span>
              <span className="num">{a.progress.have} of {a.progress.need}</span>
            </span>
          )}
          {a.missed && <span className="achievement-foot">A unit was lost for good</span>}
        </li>
      ))}
    </ul>
  );
}
