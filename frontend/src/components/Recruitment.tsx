/**
 * The Roster's Recruitment window: who joined the army and in which battle they first fought for it, and by house, who
 * isn't in the army yet and whether the run's route still lets them join (recruitment.ts). Opened from the Roster's
 * header. A unit's name opens them on the Roster, and someone not in the army their Archive entry.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./recruitment.css";
import { useMemo } from "react";
import type { Battle, RunRoute, Unit } from "../api";
import { useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { useSpoiler } from "../spoilers";
import { openFirst, recruitment, statusLabel } from "../recruitment";
import { characterKeyOfUnit } from "../portraits";
import { useReference } from "../reference/types";
import { battleName, battleSlot, kindOfScenario } from "./battle/scenarios";
import { AffiliationIcon } from "./AffiliationIcon";
import { BattlesReadError } from "./BattlesReadError";
import { SpoilerButton } from "./common";
import { Icon } from "./Icon";
import { CharLink } from "./Links";
import { Modal } from "./Modal";
import { GroupRow, UnitCell, WindowEmpty, WindowTable } from "./rosterWindowParts";
import { KeyPortrait } from "./ui";

/** A battle's story chapter, from its scenario; undefined for paralogues, auxiliary and DLC battles. */
const chapterOf = (b: Battle) => (b.scenario !== null && b.scenario !== undefined && kindOfScenario(b.scenario) === "mission" ? battleSlot(b).order : undefined);

interface Props {
  units: Unit[];
  runId: string;
  route: RunRoute | null;
  part2: boolean;
  /** Changes when a battle ends, to read the run's battles again. */
  battleVersion: number;
}

export function RecruitmentButton(props: Props) {
  const [open, setOpen] = useRosterWindow("recruitment");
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
  // Who the route takes away, or keeps open, is a story spoiler (Settings → Spoilers → Recruitment and route conditions).
  const [showRoutes, setShowRoutes] = useSpoiler("recruitment");
  const read = useRunBattles(runId, battleVersion);
  const battles = read.state === "ready" ? read.battles : null;
  const r = useMemo(
    () => recruitment(units, battles ?? [], ref?.characters ?? [], route, characterKeyOfUnit, battleName, chapterOf),
    [units, battles, ref, route],
  );
  // Whether it is too late comes from the battles, so nobody is said to be recruitable before those are read.
  const statuses = showRoutes && read.state === "ready";
  return (
    <Modal open onClose={onClose} title="Recruitment" wide className="recruitment-window">
      <div className="recruitment-sides">
        <section>
          {read.state === "error" ? <BattlesReadError onRetry={read.retry} /> : (
            <WindowTable label="In the army">
              <thead>
                <tr>
                  <th className="left" scope="col">In the army</th>
                  <th className="left" scope="col">First battle</th>
                </tr>
              </thead>
              <tbody>
                {r.joined.map((e) => (
                  <tr key={e.unit.key} className={e.unit.death ? "fallen" : undefined}>
                    <td className="left"><UnitCell unit={e.unit} part2={part2} sub={e.unit.death ? <span className="bad">Fallen</span> : e.unit.class_name} /></td>
                    <td className="left wrap">{read.state === "loading" ? <span className="quiet">…</span> : e.battle ? e.where || "A battle" : <span className="quiet">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </WindowTable>
          )}
        </section>
        <section>
          <WindowTable label="Not in the army">
            <thead>
              <tr>
                <th className="left" scope="col">
                  <span className="recruitment-status">Not in the army <SpoilerButton conceal={showRoutes} onClick={() => setShowRoutes(!showRoutes)} label={showRoutes ? "Hide who can still join" : "Show who can still join"} /></span>
                </th>
              </tr>
            </thead>
            {r.houses.map((h) => (
              <tbody key={h.house}>
                <GroupRow columns={1}><span className="recruitment-status"><AffiliationIcon house={h.house} bare /> {h.house}</span></GroupRow>
                <tr>
                  <td className="recruits">
                    <ul>
                      {(statuses ? openFirst(h.people) : h.people).map((p) => (
                        <li key={p.key} className={statuses ? `who recruit ${p.status}` : "who recruit"}>
                          <KeyPortrait portraitKey={p.key} name={p.name} part2={part2} size={36} />
                          <span className="who-text">
                            <span className="who-name"><CharLink charKey={p.key}>{p.name}</CharLink></span>
                            {statuses && <span className="who-class">{statusLabel(p)}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              </tbody>
            ))}
          </WindowTable>
          {!ref ? <WindowEmpty>Import the game's files in Settings to see who else could join</WindowEmpty>
            : !r.houses.length && <WindowEmpty>Everyone who can join is in the army</WindowEmpty>}
        </section>
      </div>
    </Modal>
  );
}
