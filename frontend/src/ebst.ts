/**
 * Effective BST.
 *
 * Offense  Auto: max(Str, Mag)  Physical: Str  Magical: Mag  Flex: (Str + Mag) / 2
 * Defense  Auto: max(Def, Res)  Physical: Def  Magical: Res  Flex: (Def + Res) / 2
 *
 *   eBST = sum(value × multiplier) / sum(multiplier), over offense, defense and the toggled stats
 *
 * whichever of HP, Mv, Dex, Spd, Lck, Cha are toggled on. With HP and Spd on (the default) that
 * is (HP + offense + defense + Spd) / 4; with nothing toggled it is the average of the two types. Every multiplier is 1
 * unless the player changes it. Offense and defense take their picked stat's multiplier (Auto picks on the raw values),
 * or their own Flex multiplier under Flex. Multipliers adding up to 0 give 0.
 */
import type { ValueKey } from "./api";

export type EbstType = "auto" | "physical" | "magical" | "flex";

export const EBST_TYPES: { id: EbstType; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "the higher of the two" },
  { id: "physical", label: "Physical", hint: "" },
  { id: "magical", label: "Magical", hint: "" },
  { id: "flex", label: "Flex", hint: "average of the two" },
];

/** Stats toggled individually for eBST; Str/Mag and Def/Res are covered by the offense/defense types. */
export const OTHER_KEYS = ["hp", "mv", "dex", "spd", "lck", "cha"] as const;
export type OtherKey = (typeof OTHER_KEYS)[number];

export type MultiplierKey = "str" | "mag" | "def" | "res" | OtherKey | "off_flex" | "def_flex";
export type Multipliers = Partial<Record<MultiplierKey, number>>;

export interface EbstConfig {
  offense: EbstType;
  defense: EbstType;
  stats: OtherKey[];
  /** One left out is 1. */
  multipliers?: Multipliers;
}

/** A run's eBST default and each unit's own setup, as Apply to all units found them (for its Undo). */
export interface EbstBackup {
  default: EbstConfig;
  units: Record<string, EbstConfig>;
}

export const multiplierOf = (cfg: EbstConfig, key: MultiplierKey) => cfg.multipliers?.[key] ?? 1;

export interface EbstResult {
  ebst: number;
  /** Stats eBST uses (for dimming the rest). */
  used: Set<ValueKey>;
}

function pick(values: Record<ValueKey, number>, kind: EbstType, physical: ValueKey, magical: ValueKey): [number, ValueKey[]] {
  const p = values[physical] ?? 0;
  const m = values[magical] ?? 0;
  switch (kind) {
    case "physical":
      return [p, [physical]];
    case "magical":
      return [m, [magical]];
    case "flex":
      return [(p + m) / 2, [physical, magical]];
    default:
      return p >= m ? [p, [physical]] : [m, [magical]];
  }
}

export function computeEbst(values: Record<ValueKey, number>, cfg: EbstConfig): EbstResult {
  const [off, offUsed] = pick(values, cfg.offense, "str", "mag");
  const [def, defUsed] = pick(values, cfg.defense, "def", "res");
  const others = OTHER_KEYS.filter((k) => cfg.stats.includes(k));
  const parts: [number, number][] = [
    [off, multiplierOf(cfg, cfg.offense === "flex" ? "off_flex" : (offUsed[0] as "str" | "mag"))],
    [def, multiplierOf(cfg, cfg.defense === "flex" ? "def_flex" : (defUsed[0] as "def" | "res"))],
    ...others.map((k): [number, number] => [values[k] ?? 0, multiplierOf(cfg, k)]),
  ];
  const weight = parts.reduce((s, [, m]) => s + m, 0);
  const ebst = weight ? parts.reduce((s, [v, m]) => s + v * m, 0) / weight : 0;
  return { ebst, used: new Set<ValueKey>([...offUsed, ...defUsed, ...others]) };
}

export const typeLabel = (t: EbstType) => EBST_TYPES.find((x) => x.id === t)?.label ?? t;

export const fmtEbst = (v: number) => v.toFixed(1);

export const DEFAULT_CONFIG: EbstConfig = { offense: "auto", defense: "auto", stats: ["hp", "spd"] };
