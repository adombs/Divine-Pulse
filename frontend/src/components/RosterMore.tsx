import { CONCEPT_ICON } from "../icons/concepts";
import { useNav } from "../nav";
import type { RosterWindow } from "../rosterWindows";
import { openRosterWindow } from "../useRosterWindow";
import { Dropdown } from "./common";
import { Icon, type IconName } from "./Icon";
import { useGameFeatures } from "../gameContext";

/** The Roster windows that fold into More when the header is narrow, in the header's order. */
export const FOLDED_WINDOWS: readonly { id: RosterWindow; label: string; icon: IconName; title: string }[] = [
  { id: "recruitment", label: "Recruitment", icon: CONCEPT_ICON.joined, title: "Who joined the army, and who could still join" },
  { id: "armory", label: "Armory", icon: CONCEPT_ICON.weapon, title: "Every weapon and item the army carries" },
  { id: "export-team", label: "Export Team", icon: CONCEPT_ICON.share, title: "Save images of the team's loadouts and run statistics, to share" },
];

/** More, in a narrow window: the less-used Roster windows, whose own buttons the header hides then (styles/roster-layout.css). */
export function RosterMore() {
  const nav = useNav();
  const { rosterWindows } = useGameFeatures();
  return (
    <Dropdown label="More" small className="roster-more">
      {(close) => (
        <div className="roster-more-items" role="group" aria-label="More windows">
          {FOLDED_WINDOWS.filter((w) => rosterWindows.includes(w.id)).map((w) => (
            <button
              key={w.id}
              type="button"
              className="btn small"
              title={w.title}
              onClick={() => {
                close();
                openRosterWindow(nav, w.id);
              }}
            >
              <Icon name={w.icon} /> {w.label}
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  );
}
