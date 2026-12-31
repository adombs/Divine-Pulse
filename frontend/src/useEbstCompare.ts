/** The Roster's Compare as switch: every unit's eBST with the same offense and defense types. */
import { useState } from "react";
import type { EbstType } from "./ebst";

export interface CompareState {
  on: boolean;
  offense: EbstType;
  defense: EbstType;
}

const COMPARE_KEY = "divine-pulse-ebst-compare";

/** The comparison switch and choices, remembered in this browser. Never saved to units. */
export function useCompare(): [CompareState, (v: CompareState) => void] {
  const [value, setValue] = useState<CompareState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COMPARE_KEY) ?? "null");
      if (saved && typeof saved.on === "boolean" && saved.offense && saved.defense) return saved;
    } catch {
      /* storage unavailable */
    }
    return { on: false, offense: "auto", defense: "auto" };
  });
  const update = (v: CompareState) => {
    setValue(v);
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(v));
    } catch {
      /* storage unavailable */
    }
  };
  return [value, update];
}
