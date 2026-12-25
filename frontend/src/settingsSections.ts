import { isCompanion } from "./companion.ts";

/** Settings' sections, in the order the page lists them. */
export type SettingsTab = "game-files" | "general" | "saves" | "ebst" | "spoilers" | "appearance" | "battle-replay" | "storage" | "about";

export const SETTINGS_SECTIONS: readonly { id: SettingsTab; label: string; blurb: string }[] = [
  { id: "general", label: "General", blurb: "Game connection and window" },
  { id: "saves", label: "Game Saves", blurb: "Snapshots of your saves, to restore" },
  { id: "game-files", label: "Game files", blurb: "Import from your own game" },
  { id: "storage", label: "Storage", blurb: "Disk space Divine Pulse uses" },
  { id: "ebst", label: "eBST", blurb: "How effective stats are counted" },
  { id: "spoilers", label: "Spoilers", blurb: "What stays hidden for now" },
  { id: "battle-replay", label: "Battle Replay", blurb: "Units, playback and overlays" },
  { id: "appearance", label: "Appearance", blurb: "Text size, font and colours" },
  { id: "about", label: "About", blurb: "Version, data folder, credits" },
];

/** The sections kept in the browser itself, so a paired phone has its own. The rest are the PC's. */
const PHONE_SECTIONS: ReadonlySet<SettingsTab> = new Set(["spoilers", "battle-replay", "appearance"]);

/** The sections this device can change: shared by the Settings page and quick search. */
export function settingsSections(phone: boolean = isCompanion()) {
  return phone ? SETTINGS_SECTIONS.filter((s) => PHONE_SECTIONS.has(s.id)) : SETTINGS_SECTIONS;
}
