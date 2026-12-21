/** Settings > Battle replay: how replays play and look, kept in this browser. */
import { useSpoilers } from "../../spoilers";
import { Segmented, Switch } from "../ui";
import { AppearanceState } from "../../appearance";
import { StaggerSlider } from "../battle/replay";
import { PanSensitivitySlider, PanSpeedSlider } from "../battle/camera";
import { BattleReplaySettings } from "../battle/OverlaySettings";
import { FACE_LOOKS, UNIT_LOOKS } from "../battle/mapIcons";
import { Group, Row } from "./SettingsRows";

export function BattleReplaySection({ state }: { state: AppearanceState }) {
  const { appearance, update } = state;
  const { preferences, setSpoiler } = useSpoilers();
  return (
    <>
      <Group title="Portraits and faces" note="When a sprite is unavailable, its portrait is used instead.">
        <Row
          label="Portraits"
          hint={
            <>
              Auto matches the run's chapter.
              {!preferences.portraits && <> Part II needs its spoiler shown.</>}
            </>
          }
        >
          <Segmented
            label="Portraits"
            value={appearance.portraits}
            onChange={(portraits) => { if (portraits === "part2") setSpoiler("portraits", true); update({ portraits }); }}
            options={[["auto", "Auto"], ["part1", "Part I"], ["part2", "Part II"]]}
          />
        </Row>
        <Row label="My unit faces" hint="In battle: unit lists, the log and cards.">
          <Segmented label="My unit faces in battle" value={appearance.myUnitFaces} onChange={(myUnitFaces) => update({ myUnitFaces })} options={FACE_LOOKS} />
        </Row>
        <Row label="Other unit faces" hint="In battle: Enemy Units, Ally Units and Third Army.">
          <Segmented label="Other unit faces in battle" value={appearance.otherUnitFaces} onChange={(otherUnitFaces) => update({ otherUnitFaces })} options={FACE_LOOKS} />
        </Row>
      </Group>
      <Group title="Battle map">
        <Row label="My units">
          <Segmented label="My units on the battle map" value={appearance.mapMine} onChange={(mapMine) => update({ mapMine })} options={UNIT_LOOKS} />
        </Row>
        <Row label="Other units">
          <Segmented label="Other units on the battle map" value={appearance.mapOthers} onChange={(mapOthers) => update({ mapOthers })} options={UNIT_LOOKS} />
        </Row>
        <Row label="Group actions" hint="Actions in a row on the same unit replay together.">
          <Switch checked={appearance.groupActions} label="Replay grouped actions together" onChange={(groupActions) => update({ groupActions })} />
        </Row>
        {appearance.groupActions && (
          <>
            <Row label="Stagger grouped actions" hint="Play grouped actions one after another.">
              <Switch checked={appearance.staggerActions} label="Stagger grouped actions" onChange={(staggerActions) => update({ staggerActions })} />
            </Row>
            {appearance.staggerActions && (
              <Row label="Stagger" hint="0%: all at once. 100%: one after another.">
                <StaggerSlider value={appearance.actionStagger} onChange={(actionStagger) => update({ actionStagger })} />
              </Row>
            )}
          </>
        )}
        <Row label="Camera pan speed" hint="How fast the camera moves to the next action.">
          <PanSpeedSlider value={appearance.panSpeed} onChange={(panSpeed) => update({ panSpeed })} />
        </Row>
        <Row label="Camera pan sensitivity" hint="How close to the edge before the camera pans.">
          <PanSensitivitySlider value={appearance.panMargin} onChange={(panMargin) => update({ panMargin })} />
        </Row>
      </Group>
      <p className="set-group-note">For the battle page. Export Video has its own.</p>
      <BattleReplaySettings />
    </>
  );
}
