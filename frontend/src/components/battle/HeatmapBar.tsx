/** The heatmap's controls and legend, under the map's camera tools: what to count, whose tiles, which turns. */
import { useMemo } from "react";
import type { Battle } from "../../api";
import { plural } from "../../format";
import { Segmented } from "../ui";
import { HEAT_LEVELS, HEAT_METRICS, type Heat, type HeatOptions, type HeatSide, heatTurns, heatUnits } from "./heatmap";
import { TEAM_LABEL } from "./marks";

const SIDES: readonly (readonly [HeatSide, string])[] = [
  ["all", "Everyone"],
  ["player", TEAM_LABEL.player],
  ["enemy", TEAM_LABEL.enemy],
  ["ally", TEAM_LABEL.ally],
  ["third", TEAM_LABEL.third],
];

/** The words for what a tile's count is, as "3 fights" or "14 HP". */
export function heatCount(metric: HeatOptions["metric"], n: number): string {
  return metric === "damage" ? `${n} HP lost` : metric === "fights" ? plural(n, "fight") : metric === "falls" ? plural(n, "fall") : plural(n, "unit turn");
}

export function HeatmapBar({ battle, options, onChange, heat }: { battle: Battle; options: HeatOptions; onChange: (next: HeatOptions) => void; heat: Heat }) {
  const span = heatTurns(battle);
  const units = useMemo(() => heatUnits(battle), [battle]);
  if (!span) return null;
  const [first, last] = options.turns ?? span;
  const turns = Array.from({ length: span[1] - span[0] + 1 }, (_, i) => span[0] + i);
  const set = (change: Partial<HeatOptions>) => onChange({ ...options, ...change });
  // Both ends cover every turn when they are the first and the last.
  const range = (from: number, to: number): HeatOptions["turns"] => (from === span[0] && to === span[1] ? null : [from, to]);
  // Only the units of the army chosen are offered, and a unit picked keeps its own army.
  const offered = units.filter((u) => options.side === "all" || u.side === options.side);
  return (
    <div className="heat-bar" role="group" aria-label="Heatmap">
      <Segmented size="mini" label="Heatmap shows" value={options.metric} options={HEAT_METRICS.map((m) => [m.metric, m.label, m.title] as const)} onChange={(metric) => set({ metric })} />
      <select value={options.side} onChange={(e) => set({ side: e.target.value as HeatSide, unit: null })} aria-label="Whose tiles">
        {SIDES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <label className="heat-field">
        <select value={options.unit ?? ""} onChange={(e) => set({ unit: e.target.value || null })} aria-label="Heatmap unit">
          <option value="">Every unit</option>
          {offered.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      </label>
      <label className="heat-field">
        <span className="muted">Turns</span>
        <select value={first} onChange={(e) => set({ turns: range(Number(e.target.value), Math.max(last, Number(e.target.value))) })} aria-label="First turn">
          {turns.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <span className="muted">to</span>
        <select value={last} onChange={(e) => set({ turns: range(Math.min(first, Number(e.target.value)), Number(e.target.value)) })} aria-label="Last turn">
          {turns.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <span className="heat-legend" role="img" aria-label={heat.max ? `Least 1 to most ${heatCount(options.metric, heat.max)}` : "Nothing counted"}>
        <span className="muted">{heat.max ? 1 : 0}</span>
        {Array.from({ length: HEAT_LEVELS }, (_, i) => <span key={i} className={`heat-swatch heat-l${i + 1}`} />)}
        <span className="muted">{heat.max}</span>
      </span>
    </div>
  );
}
