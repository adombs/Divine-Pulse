import type { GameFilesStatus } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { importContents, reprocessLine } from "./contents";

/** The Game files card's list of what the import holds, and the reprocess warning naming what it would add. */
export function ImportContents({ status }: { status: GameFilesStatus }) {
  const { rows, adds, outdated } = importContents(status);
  return <>
    {outdated && <div className="game-files-warning" role="alert"><Icon name={CONCEPT_ICON.warning} />{reprocessLine(adds)}</div>}
    {rows.length > 0 && <ul className="game-files-contents" aria-label="What your game files hold">
      {rows.map((row) => <li key={row.id}>
        <Icon name={row.present ? CONCEPT_ICON.done : CONCEPT_ICON.warning} className={row.present ? "found" : outdated ? "missing-required" : "missing-optional"} />
        <div><strong>{row.name}</strong>{row.note && <span className="set-hint">{row.note}</span>}</div>
      </li>)}
    </ul>}
  </>;
}
