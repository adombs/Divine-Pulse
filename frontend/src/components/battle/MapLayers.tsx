/**
 * The battle map's layers: the recorded battle's heatmap, switched on with the map's tools with its options under the
 * units list, and the danger zones, chosen in the map's own legend (Layers), or under the units list when Settings took
 * the legend off the map. Both choices are kept between battles.
 */
import "./map-layers.css";
import { useMemo, useState } from "react";
import type { Battle } from "../../api";
import { readKeptOne, useKept } from "../../keptChoices";
import { cornerStacks, CORNERS, loadBattleOverlaySettings } from "../../exporting/videoLog";
import { Segmented } from "../ui";
import { HeatmapBar } from "./HeatmapBar";
import { DANGER_MODES, type DangerMode } from "./dangerZone";
import { DEFAULT_HEAT, heatCounts, type HeatOptions, heatTurns } from "./heatmap";
import { hasMap } from "./map";
import type { Item } from "./model";

export const KEPT_LAYERS = { heat: "divine-pulse-map-heatmap", danger: "divine-pulse-map-danger" } as const;

export type MapLayers = ReturnType<typeof useMapLayers>;

export function useMapLayers(battle: Battle, items: Item[]) {
  // A recorded battle's heatmap: off until asked for, then kept on for the next battle.
  const [heatOn, setHeatOn] = useKept<boolean>(KEPT_LAYERS.heat, (raw) => readKeptOne<boolean>(raw, [true, false], false));
  const [heatOptions, setHeatOptions] = useState<HeatOptions>(DEFAULT_HEAT);
  const [dangerMode, setDangerMode] = useKept<DangerMode>(KEPT_LAYERS.danger, (raw) => readKeptOne(raw, DANGER_MODES, "game"));
  const canHeat = !battle.active && hasMap(battle) && heatTurns(battle) !== null;
  const heat = useMemo(() => (heatOn && canHeat ? heatCounts(battle, items, heatOptions) : null), [heatOn, canHeat, battle, items, heatOptions]);
  return { heatOn, setHeatOn, heatOptions, setHeatOptions, canHeat, heat, dangerMode, setDangerMode };
}

/** Whether the map's legend is over the Overview's map, where the layers are chosen (Settings can take it off). */
export function legendOnMap(): boolean {
  const stacks = cornerStacks(loadBattleOverlaySettings());
  return CORNERS.some((c) => stacks[c].includes("counts"));
}

/** The heatmap's options, under the units while it is on. */
export function HeatmapOptions({ battle, layers }: { battle: Battle; layers: MapLayers }) {
  const { heat, heatOptions, setHeatOptions } = layers;
  return heat && <HeatmapBar battle={battle} options={heatOptions} onChange={setHeatOptions} heat={heat} />;
}

/** Which danger zones the map shades: the game's own or every enemy's; in a replay, none or every enemy's. */
export function DangerZoneControl({ battle, layers, live }: { battle: Battle; layers: MapLayers; live: boolean }) {
  if (!hasMap(battle)) return null;
  const options: readonly (readonly [DangerMode, string, string])[] = live
    ? [["game", "As in game", "What the game shows: its Danger Area (ZR) and the enemies you marked (A)"], ["always", "Always", "Every enemy's range, whatever the game shows"]]
    : [["game", "Off", "No danger zones in the replay"], ["always", "Every enemy", "Every enemy's range at each step of the replay"]];
  return (
    <div className="map-layers">
      <span className="map-layers-label">Danger zone</span>
      <Segmented size="mini" label="Danger zone" value={layers.dangerMode} options={options} onChange={layers.setDangerMode} />
    </div>
  );
}
