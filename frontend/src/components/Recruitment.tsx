/**
 * The Roster's Recruitment window: who joined the army and in which battle they first fought for it, and by house, who
 * isn't in the army yet and whether the run's route still lets them join (recruitment.ts). Opened from the Roster's
 * header. A unit's name opens them on the Roster, and someone not in the army their Archive entry.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./recruitment.css";
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type RunRoute, type Unit } from "../api";
import { joinedLine, recruitment, statusLabel } from "../recruitment";
import { characterKeyOfUnit } from "../portraits";
import { useReference } from "../reference/types";
import { battleName } from "./battle/scenarios";
import { plural } from "../format";
import { AffiliationIcon } from "./AffiliationIcon";
import { Icon } from "./Icon";
import { CharLink, UnitLink } from "./Links";
import { Modal } from "./Modal";
import { KeyPortrait, Portrait } from "./ui";

interface Props {
  units: Unit[];
  runId: string;
  route: RunRoute | null;
  part2: boolean;
  /** Changes when a battle ends, to read the run's battles again. */
  battleVersion: number;
}

export function RecruitmentButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="Who joined the army, and who could still join">
        <Icon name={CONCEPT_ICON.joined} /> Recruitment
      </button>
      {open && <RecruitmentWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RecruitmentWindow({ units, runId, route, part2, battleVersion, onClose }: Props & { onClose: () => void }) {
  const ref = useReference();
  const [battles, setBattles] = useState<Battle[] | null>(null);
  useEffect(() => {
    let live = true;
    api.battles(runId).then((list) => { if (live) setBattles(list); }, () => { if (live) setBattles([]); });
    return () => { live = false; };
  }, [runId, battleVersion]);
  const r = useMemo(
    () => recruitment(units, battles ?? [], ref?.characters ?? [], route, characterKeyOfUnit, battleName),
    [units, battles, ref, route],
  );
  return (
    <Modal open onClose={onClose} title="Recruitment" icon={<Icon name={CONCEPT_ICON.joined} />} className="recruitment-window">
      <h3 className="recruitment-heading">In the army</h3>
      <p className="recruitment-note">{plural(r.joined.length, "unit")}, in the order they first fought for it{battles === null ? " (reading the run's battles…)" : ""}.</p>
      <ol className="recruitment-joined">
        {r.joined.map((e) => (
          <li key={e.unit.key} className={e.unit.death ? "fallen" : undefined}>
            <Portrait unit={e.unit} part2={part2} size={32} />
            <b><UnitLink unitKey={e.unit.key} name={e.unit.name} before={onClose} /></b>
            <span className="recruitment-where">{joinedLine(e)}{e.unit.death ? " · fallen" : ""}</span>
          </li>
        ))}
      </ol>
      <h3 className="recruitment-heading">Not in the army</h3>
      {!ref ? (
        <p className="recruitment-note">Import the game's files in Settings to see who else could join.</p>
      ) : !r.houses.length ? (
        <p className="recruitment-note">Everyone who can join is in the army.</p>
      ) : (
        <>
          <p className="recruitment-note">
            {r.house ? `Your house: ${r.house}. ` : "The run's house isn't known yet. "}
            Recruitment deadlines aren't checked: "Recruitable" means the route allows it.
          </p>
          {r.houses.map((h) => (
            <section key={h.house} className="recruitment-house">
              <h4><AffiliationIcon house={h.house} bare /> {h.house}</h4>
              <ul>
                {h.people.map((p) => (
                  <li key={p.key} className={`recruit ${p.status}`}>
                    <KeyPortrait portraitKey={p.key} name={p.name} part2={part2} size={28} />
                    <span><CharLink charKey={p.key}>{p.name}</CharLink></span>
                    <small>{statusLabel(p.status)}</small>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Modal>
  );
}
