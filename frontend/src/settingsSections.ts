/** Settings' sections, in the order the page lists them: shared by the Settings page and quick search. */
export type SettingsTab = "game-files" | "general" | "games" | "saves" | "ebst" | "spoilers" | "appearance" | "battle-replay" | "storage" | "about";

export const SETTINGS_SECTIONS: readonly { id: SettingsTab; label: string; blurb: string }[] = [
  { id: "general", label: "General", blurb: "Game connection and window" },
  { id: "games", label: "Games and emulators", blurb: "What is running, emulator programs" },
  { id: "saves", label: "Game Saves", blurb: "Snapshots of your saves, to restore" },
  { id: "game-files", label: "Game files", blurb: "Import from your own game" },
  { id: "storage", label: "Storage", blurb: "Disk space Divine Pulse uses" },
  { id: "ebst", label: "eBST", blurb: "How effective stats are counted" },
  { id: "spoilers", label: "Spoilers", blurb: "What stays hidden for now" },
  { id: "battle-replay", label: "Battle Replay", blurb: "Units, playback and overlays" },
  { id: "appearance", label: "Appearance", blurb: "Text size, font and colours" },
  { id: "about", label: "About", blurb: "Version, data folder, credits" },
];
