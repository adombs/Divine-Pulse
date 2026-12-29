/** Settings > Appearance: fonts, text size, colours and the like, applied at once and kept in this browser. */
import { useEffect, useState } from "react";
import { Segmented, Switch } from "../ui";
import { AppearanceState, FONTS, TEXT_SCALE, loadFont } from "../../appearance";
import { StepSlider } from "../Slider";
import { Group, Row } from "./SettingsRows";

const TEXT_STOPS = Math.round((TEXT_SCALE.max - TEXT_SCALE.min) / TEXT_SCALE.step) + 1;

export function AppearanceSection({ state }: { state: AppearanceState }) {
  const { appearance, update } = state;
  // Load every font so the previews below render in their own typeface.
  useEffect(() => FONTS.forEach(loadFont), []);
  // The text size waits for Apply: resizing everything while the slider is dragged makes the page jump.
  const [textScale, setTextScale] = useState(appearance.textScale);
  useEffect(() => setTextScale(appearance.textScale), [appearance.textScale]);
  return (
    <>
      <Group title="Text">
        <Row label="Text size">
          <StepSlider
            label="Text size"
            bare
            stops={TEXT_STOPS}
            value={Math.round((textScale - TEXT_SCALE.min) / TEXT_SCALE.step)}
            onChange={(i) => setTextScale(Math.round((TEXT_SCALE.min + i * TEXT_SCALE.step) * 100) / 100)}
            valueText={`${Math.round(textScale * 100)}%`}
            variant="timeline"
            slim
            after={
              <>
                <span className="text-size-value">{Math.round(textScale * 100)}%</span>
                <button type="button" className="btn small" disabled={textScale === appearance.textScale} onClick={() => update({ textScale })}>
                  Apply
                </button>
                {appearance.textScale !== 1 && (
                  <button type="button" className="link-btn" onClick={() => update({ textScale: 1 })}>
                    Reset
                  </button>
                )}
              </>
            }
          />
        </Row>
        <Row label="Font" wide>
          <div className="font-grid" role="radiogroup" aria-label="Font">
            {FONTS.map((f) => (
              <button
                type="button"
                role="radio"
                aria-checked={appearance.font === f.id}
                key={f.id}
                className={`font-option item ${appearance.font === f.id ? "selected" : ""}`}
                onClick={() => update({ font: f.id })}
              >
                <span className="font-name" style={{ fontFamily: f.heading }}>
                  {f.label}
                </span>
                <span className="font-sample" style={{ fontFamily: f.text }}>
                  Lysithea von Ordelia
                </span>
                <span className="font-nums" style={{ fontFamily: f.nums }}>
                  Str 17 · Mag 23 · eBST 19.5
                </span>
                <span className="font-desc">{f.description}</span>
              </button>
            ))}
          </div>
        </Row>
      </Group>
      <Group title="Colours">
        <Row
          label="Colour-blind friendly"
          hint="Blue and orange in place of green and red: better and worse, kept and broken, ally and enemy units. Pictures and videos you export use it too."
        >
          <Switch checked={appearance.colourBlind} label="Colour-blind friendly colours" onChange={(colourBlind) => update({ colourBlind })} />
        </Row>
      </Group>
      <Group title="Start">
        <Row label="On start" hint="Where I left off loads the run you had open and reopens its page after a restart. If that run is gone, Home opens.">
          <Segmented
            label="On start"
            value={appearance.onStart}
            onChange={(onStart) => update({ onStart })}
            options={[
              ["home", "Home", "Open on Home and choose a run to load"],
              ["resume", "Where I left off", "Load the last run and reopen its page"],
            ]}
          />
        </Row>
      </Group>
    </>
  );
}

/** Settings > Battle Replay: how units look in battle and on the map, how a replay plays, then the map's overlays. */
