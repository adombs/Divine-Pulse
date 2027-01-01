/** The Builds window's Paste a build: text from a post or from Export Team, read into builds to add (buildText.ts). */
import { useMemo, useState } from "react";
import { tidyAbility } from "../../appearance";
import { readBuildText, type ReadBuild } from "../../buildText";
import { CONCEPT_ICON } from "../../icons/concepts";
import { SKILL_LABEL, type ReferenceData } from "../../reference/types";
import { Icon } from "../Icon";

export function PasteBuild({ data, working, onAdd, onClose }: {
  data: ReferenceData | null;
  working: boolean;
  onAdd: (builds: ReadBuild[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const found = useMemo(() => readBuildText(text, data, SKILL_LABEL, tidyAbility), [text, data]);
  return (
    <div className="builds-paste">
      <label htmlFor="build-text">Paste a build</label>
      <textarea id="build-text" autoFocus rows={6} value={text} placeholder={"Wyvern Lord\nClass path: Fighter → Brigand → Wyvern Lord\nSkills: Axe A, Flying A"} onChange={(e) => setText(e.target.value)} />
      <div role="status">
        {found.map((b, i) => (
          <p key={i}>
            <strong>{b.name}</strong>
            {b.left.length > 0 && <span className="build-left"><Icon name={CONCEPT_ICON.warning} /> Left out, not known or no room: {b.left.join(", ")}</span>}
          </p>
        ))}
        {!found.length && text.trim() && <p className="muted">No build in this text. It needs lines such as “Class path: Brigand → Wyvern Lord”.</p>}
      </div>
      <div className="builds-paste-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={!found.length || working} onClick={() => onAdd(found)}>{found.length > 1 ? `Add ${found.length} builds` : "Add build"}</button>
      </div>
    </div>
  );
}
