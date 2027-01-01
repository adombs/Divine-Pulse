/** A unit's level and ranks on its Roster card: Three Houses' skill ranks, and Awakening's level and weapon ranks. */
import { WEAPON_KEYS, type Unit } from "../../api";
import { SKILL_LABEL, type Character, type SkillKey } from "../../reference/types";
import { WEAPON_LABEL, weaponRankTitle } from "../../unitComparison";
import { RankIcon } from "../RankIcon";
import { SkillIcon } from "../SkillIcon";

export function SkillRanks({ unit, character }: { unit: Unit; character: Character | undefined }) {
  const skills = Object.entries(unit.skills ?? {}) as [SkillKey, { rank: string; exp: number }][];
  if (!skills.length) return null;
  return (
    <div className="roster-skills" role="group" aria-label="Current skill ranks">
      {skills.map(([skill, value]) => {
        const aptitude = character?.skills[skill]?.aptitude ?? null;
        const iconAptitude = aptitude === "budding" || aptitude === null ? undefined : aptitude;
        return <span className={`skill-chip roster-skill aptitude-chip ${aptitude ?? ""}`} key={skill} title={`${SKILL_LABEL[skill]}: ${value.rank} · ${value.exp} EXP within this rank${aptitude ? ` · ${aptitude.replace("_", " and ")}` : ""}`}>
          <SkillIcon skill={skill} aptitude={iconAptitude} /><RankIcon rank={value.rank} title="" />
        </span>;
      })}
    </div>
  );
}

/** The weapons the unit's class uses, with their ranks in words: Awakening's own icons aren't read. */
export function WeaponRanks({ unit }: { unit: Unit }) {
  const used = WEAPON_KEYS.filter((w) => unit.weapon_ranks?.[w]);
  if (!used.length) return null;
  return (
    <div className="weapon-ranks" role="group" aria-label="Weapon ranks">
      {used.map((w) => {
        const own = unit.weapon_ranks![w]!;
        return <span className="skill-chip" key={w} title={weaponRankTitle(w, own)}>{WEAPON_LABEL[w]} <b>{own.rank}</b></span>;
      })}
    </div>
  );
}

/** "3 · 45 EXP", or a dash until read. */
export const levelText = (unit: Unit) => (unit.level ? <>{unit.level} <span className="muted">· {unit.exp ?? 0} EXP</span></> : "—");

export function LevelCell({ unit }: { unit: Unit }) {
  return <td className="num" title={unit.level ? `${unit.exp ?? 0} EXP` : "Not read yet"}>{unit.level ?? "—"}</td>;
}
