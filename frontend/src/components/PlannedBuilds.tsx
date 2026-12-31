/**
 * Export Team's Planned builds picture (#649): a card per unit with a plan, with its class path, the skill ranks to
 * reach and what it is planned to learn, carry and lead, and a tick on what it already has (plannedBuild.ts).
 */
import "./planned-builds.css";
import type { ReactNode } from "react";
import type { Unit } from "../api";
import { tidyAbility } from "../appearance";
import { CONCEPT_ICON } from "../icons/concepts";
import { buildProgress, plannedBuild, type BuildLine, type PlannedBuild } from "../plannedBuild";
import { nameOfKey } from "../planTransfer";
import { unitForCharacter } from "../portraits";
import { AbilityIcon, ArtIcon, ItemIcon } from "../reference/icons";
import { SKILL_LABEL, useReference } from "../reference/types";
import { livingUnits } from "../roster";
import { Icon } from "./Icon";
import { PackedCard, wholeSection, type Piece } from "./PackedCard";
import { RankIcon } from "./RankIcon";
import { SkillIcon } from "./SkillIcon";
import { TierIcon } from "./reference/TierIcon";
import { UnitFaceImage, type ExportFace } from "./TeamExport";

/** The builds of the units picked that have one, in their order; those who fell are left out, as in the Team plan. */
export function usePlannedBuilds(chosen: readonly Unit[], everyone: Unit[], notes: boolean): { builds: PlannedBuild[]; anyNotes: boolean } {
  const reference = useReference();
  const living = livingUnits(chosen);
  const nameOf = (key: string) => unitForCharacter(key, everyone)?.name ?? reference?.characters.find((c) => c.key === key)?.name ?? nameOfKey(key);
  return {
    builds: living.map((u) => plannedBuild(u, { nameOf, tidy: tidyAbility, skillLabels: SKILL_LABEL, notes })).filter((b): b is PlannedBuild => !!b),
    anyNotes: living.some((u) => !!u.plan?.notes?.trim()),
  };
}

/** The card's columns are at least this tall (px), so a plan of the usual size takes two. */
const CARD_ROOM = 300;

const Tick = () => <span className="build-tick" role="img" aria-label="Has it"><Icon name={CONCEPT_ICON.done} /></span>;

function BuildCard({ build, unit, part2, face }: { build: PlannedBuild; unit: Unit; part2: boolean; face: ExportFace }) {
  const reference = useReference();
  const line = (icon: ReactNode) => (l: BuildLine) => ({ key: l.name, icon, name: l.name, uses: l.have ? <Tick /> : undefined });
  const progress = buildProgress(build);
  const pieces: Piece[] = [
    {
      key: "head",
      node: (
        <header className="team-card-head">
          <UnitFaceImage unit={unit} part2={part2} size={64} face={face} />
          <div className="team-card-name">
            <b>{build.name}</b>
            <span>{build.className || "—"}</span>
          </div>
          {progress && <span className={`build-progress${build.reached === build.total ? " all" : ""}`} title="How much of the plan the unit already has">{build.reached}<small>/{build.total}</small></span>}
        </header>
      ),
    },
    ...wholeSection("Class path", build.classes.map((c) => {
      const tier = reference?.classes.find((x) => x.name === c.name)?.tier;
      return line(tier ? <TierIcon tier={tier} size={22} decorative /> : <span />)(c);
    })),
    ...wholeSection("Skills", build.skills.map((s) => ({
      key: s.skill,
      icon: <SkillIcon skill={s.skill} />,
      name: s.name,
      uses: <span className="build-rank">{!s.have && s.now && <><RankIcon rank={s.now} /><Icon name={CONCEPT_ICON.go} /></>}<RankIcon rank={s.rank} />{s.have && <Tick />}</span>,
    }))),
    ...wholeSection("Abilities", build.abilities.map((a) => line(<AbilityIcon name={a.name} />)(a))),
    ...wholeSection("Combat Arts", build.arts.map((a) => line(<ArtIcon name={a.name} />)(a))),
    ...wholeSection("Equipment", build.equipment.map((e) => line(<ItemIcon name={e.name} />)(e))),
    ...wholeSection("Battalion", build.battalion ? [line(<Icon name={CONCEPT_ICON.battalion} />)(build.battalion)] : []),
    ...wholeSection("Supports", build.supports.map((s) => ({ key: s.name, icon: <Icon name={CONCEPT_ICON.supports} />, name: s.name, uses: s.rank }))),
    ...wholeSection("Notes", [], build.notes && <p className="build-notes">{build.notes}</p>),
  ];
  return <PackedCard pieces={pieces} shows={JSON.stringify([build, part2, face])} room={CARD_ROOM} />;
}

/** The cards, `perRow` side by side, in the order of the builds. */
export function PlannedBuilds({ builds, units, perRow, part2, face }: { builds: readonly PlannedBuild[]; units: ReadonlyMap<string, Unit>; perRow: number; part2: boolean; face: ExportFace }) {
  const rows = Array.from({ length: Math.ceil(builds.length / perRow) }, (_, r) => builds.slice(r * perRow, (r + 1) * perRow));
  return (
    <div className="team-rows build-rows">
      {rows.map((row, r) => (
        <div key={r} className="team-row">
          {row.map((b) => <BuildCard key={b.key} build={b} unit={units.get(b.key)!} part2={part2} face={face} />)}
        </div>
      ))}
    </div>
  );
}
