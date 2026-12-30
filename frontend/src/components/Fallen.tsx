/**
 * The Roster's Fallen window: every unit the run lost, in the order they fell (fallen.ts), with where, when and to
 * whom, the level and class they had then, and the battles they fought before. Each opens the battle's replay at the
 * fall. Opened from the Fallen divider in the Roster's list. A name opens the unit on the Roster, a class or a named
 * foe its Archive entry.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./fallen.css";
import { useMemo } from "react";
import type { Unit } from "../api";
import { useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { useNav } from "../nav";
import { fallenList, fallenWhere } from "../fallen";
import { battleName } from "./battle/scenarios";
import { BattlesReadError } from "./BattlesReadError";
import { Icon } from "./Icon";
import { CharNameLink, ClassLink } from "./Links";
import { Modal } from "./Modal";
import { UnitCell, WindowEmpty, WindowTable } from "./rosterWindowParts";

interface Props {
  units: Unit[];
  runId: string;
  part2: boolean;
  /** Changes when a battle ends, to read the run's battles again. */
  battleVersion: number;
}

export function FallenButton({ units }: Pick<Props, "units">) {
  const [, setOpen] = useRosterWindow("fallen");
  return (
    <button type="button" className="link-btn fallen-open" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title="Every unit the run lost, and how">
      See how they fell ({units.filter((u) => u.death).length})
    </button>
  );
}

/** The window at its address, apart from its button: quick search opens it when no Fallen group is listed too. */
export function FallenWindowAtRoute(props: Props) {
  const [open, setOpen] = useRosterWindow("fallen");
  return open ? <FallenWindow {...props} onClose={() => setOpen(false)} /> : null;
}

export function FallenWindow({ units, runId, part2, battleVersion, onClose }: Props & { onClose: () => void }) {
  const nav = useNav();
  const read = useRunBattles(runId, battleVersion);
  const battles = read.state === "ready" ? read.battles : null;
  const entries = useMemo(() => fallenList(units, battles ?? [], battleName), [units, battles]);
  // While the battles are being read, what comes from them is on its way rather than unknown.
  const unread = read.state === "loading" ? "…" : "—";
  return (
    <Modal open onClose={onClose} title="Fallen" wide>
      {read.state === "error" ? <BattlesReadError onRetry={read.retry} />
        : !entries.length ? <WindowEmpty>Nobody has fallen</WindowEmpty> : (
          <WindowTable className="fallen-table" label="Fallen">
            <thead>
              <tr>
                <th className="left" scope="col">Unit</th>
                <th scope="col" title="Level when they fell">Level</th>
                <th scope="col" title="Battles fought before this one">Battles</th>
                <th className="left" scope="col">Fell in</th>
                <th scope="col">Turn</th>
                <th className="left" scope="col">Fell to</th>
                <th scope="col"><span className="sr-only">Replay</span></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.unit.key}>
                  <td className="left"><UnitCell unit={e.unit} part2={part2} sub={e.className && <ClassLink name={e.className} />} /></td>
                  <td className="num">{e.level ?? <span className="quiet">{unread}</span>}</td>
                  <td className="num">{read.state === "ready" ? e.battlesBefore : <span className="quiet">{unread}</span>}</td>
                  <td className="left wrap">{fallenWhere(e)}</td>
                  <td className="num">{e.turn ?? <span className="quiet">—</span>}</td>
                  <td className="left wrap">{e.by ? <CharNameLink name={e.by} /> : <span className="quiet">—</span>}</td>
                  <td>
                    {e.battle && (
                      <button type="button" className="btn small" onClick={() => nav.go({ page: "battle", id: e.battle!.id, fell: e.unit.key })} title="Open the battle's replay at the fall">
                        <Icon name={CONCEPT_ICON.play} /> Replay
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </WindowTable>
        )}
    </Modal>
  );
}
