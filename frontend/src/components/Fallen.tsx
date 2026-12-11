/**
 * The Roster's Fallen window: every unit the run lost, in the order they fell (fallen.ts), with where, when and to
 * whom, the level and class they had then, and the battles they fought before. Each opens the battle's replay at the
 * fall. Opened from the Fallen divider in the Roster's list.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./fallen.css";
import { useEffect, useMemo, useState } from "react";
import { api, type Battle, type Unit } from "../api";
import { useNav } from "../nav";
import { fallenLine, fallenList } from "../fallen";
import { battleName } from "./battle/scenarios";
import { plural } from "../format";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { Portrait } from "./ui";

interface Props {
  units: Unit[];
  runId: string;
  part2: boolean;
  /** Changes when a battle ends, to read the run's battles again. */
  battleVersion: number;
}

export function FallenButton(props: Props) {
  const [open, setOpen] = useState(false);
  const count = props.units.filter((u) => u.death).length;
  return (
    <>
      <button type="button" className="link-btn fallen-open" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title="Every unit the run lost, and how">
        See how they fell ({count})
      </button>
      {open && <FallenWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function FallenWindow({ units, runId, part2, battleVersion, onClose }: Props & { onClose: () => void }) {
  const nav = useNav();
  const [battles, setBattles] = useState<Battle[] | null>(null);
  useEffect(() => {
    let live = true;
    api.battles(runId).then((list) => { if (live) setBattles(list); }, () => { if (live) setBattles([]); });
    return () => { live = false; };
  }, [runId, battleVersion]);
  const entries = useMemo(() => fallenList(units, battles ?? [], battleName), [units, battles]);
  return (
    <Modal open onClose={onClose} title="Fallen" icon={<Icon name={CONCEPT_ICON.dead} />} className="fallen-window">
      <p className="fallen-count">{plural(entries.length, "unit")} lost, in the order they fell{battles === null ? " (reading the run's battles…)" : ""}.</p>
      <ol className="fallen-list">
        {entries.map((e) => (
          <li key={e.unit.key} className="fallen-entry">
            <Portrait unit={e.unit} part2={part2} size={44} />
            <div className="fallen-text">
              <b>{e.unit.name}</b>
              <span className="fallen-then">
                {[e.className, e.level !== null ? `level ${e.level}` : null].filter(Boolean).join(", ")}
                {(e.className || e.level !== null) && " · "}
                {e.battlesBefore ? `${plural(e.battlesBefore, "battle")} before` : "their first battle"}
              </span>
              <span className="fallen-where">{fallenLine(e)}</span>
            </div>
            {e.battle && (
              <button type="button" className="btn small" onClick={() => { onClose(); nav.go({ page: "battle", id: e.battle!.id, fell: e.unit.key }); }} title="Open the battle's replay at the fall">
                <Icon name={CONCEPT_ICON.play} /> Replay
              </button>
            )}
          </li>
        ))}
      </ol>
    </Modal>
  );
}
