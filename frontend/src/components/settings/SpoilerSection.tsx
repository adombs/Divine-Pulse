/** Settings > Spoilers: what the app may show before you reach it in the game. */
import { SPOILER_CATEGORIES, SpoilerCategory, setAllSpoilers, setSpoilers, useSpoilers } from "../../spoilers";
import { ToastState } from "../Toasts";
import { SpoilerButton } from "../common";
import { Group, Row } from "./SettingsRows";

export function SpoilerSection({ toasts }: { toasts: ToastState }) {
  const { preferences, setSpoiler } = useSpoilers();
  const categories = Object.keys(SPOILER_CATEGORIES) as SpoilerCategory[];
  const shown = categories.filter((c) => preferences[c]).length;
  // Show all and Hide all overwrite each category's choice; Undo puts those choices back. A click that changes nothing shows no toast.
  const setAll = (show: boolean) => {
    const previous = setAllSpoilers(show);
    const changed = categories.filter((c) => previous[c] !== show).length;
    if (!changed) return;
    toasts.push({
      kind: "ok",
      title: `${show ? "Showed" : "Hid"} ${changed} spoiler categor${changed === 1 ? "y" : "ies"}`,
      ttl: 9000,
      action: { label: "Undo", run: () => { setSpoilers(previous); } },
    });
  };
  return (
    <Group
      title={`${shown} of ${categories.length} shown`}
      
      right={
        <div className="settings-actions">
          <SpoilerButton onClick={() => setAll(true)} label="Show all spoilers" />
          <SpoilerButton conceal onClick={() => setAll(false)} label="Hide all spoilers" />
        </div>
      }
    >
      {categories.map((category) => (
        <Row
          key={category}
          label={SPOILER_CATEGORIES[category].label}
          hint={<span aria-live="polite"><strong className={`spoiler-state${preferences[category] ? " shown" : ""}`}>{preferences[category] ? "Shown" : "Hidden"}:</strong> {SPOILER_CATEGORIES[category].hint}</span>}
        >
          <SpoilerButton conceal={preferences[category]} onClick={() => setSpoiler(category, !preferences[category])} label={`${preferences[category] ? "Hide" : "Show"} ${SPOILER_CATEGORIES[category].label.toLowerCase()}`} />
        </Row>
      ))}
    </Group>
  );
}

/** A multiplier of 0 or more; what's typed is kept until the box is left, and only a usable number is taken. */
