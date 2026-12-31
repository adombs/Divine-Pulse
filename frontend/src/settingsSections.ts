import { isCompanion } from "./companion.ts";

/** Settings' sections, in the order the page lists them. */
export type SettingsTab = "game-files" | "general" | "saves" | "ebst" | "spoilers" | "appearance" | "battle-replay" | "storage" | "about";

/** `holds`: the names of the settings inside, and other words for them, which quick search finds the section by. */
export const SETTINGS_SECTIONS: readonly { id: SettingsTab; label: string; blurb: string; holds: string }[] = [
  { id: "general", label: "General", blurb: "Game connection and window", holds: "read the game from eden ryujinx ryubing astris recomp launch with game maximum raw recordings repeated battles duplicates phone companion tablet pair wi-fi check for updates full screen fullscreen windowed" },
  { id: "saves", label: "Game Saves", blurb: "Snapshots of your saves, to restore", holds: "save folder back up saves backup automatic snapshots" },
  { id: "game-files", label: "Game files", blurb: "Import from your own game", holds: "nsp dump folder prod keys reprocess dlc languages" },
  { id: "storage", label: "Storage", blurb: "Disk space and backups", holds: "back up everything restore from a backup file size deleted runs" },
  { id: "ebst", label: "eBST", blurb: "How effective stats are counted", holds: "multipliers offense defense type" },
  { id: "spoilers", label: "Spoilers", blurb: "What stays hidden for now", holds: "hidden crests recruitment post timeskip portraits story classes endings" },
  { id: "battle-replay", label: "Battle Replay", blurb: "Units, playback and overlays", holds: "portraits faces sprites group actions stagger camera pan speed sensitivity move arrows target lines hp bars" },
  { id: "appearance", label: "Appearance", blurb: "Text size, font and colours", holds: "colour blind color blind friendly on start where i left off resume" },
  { id: "about", label: "About", blurb: "Version, data folder, credits", holds: "copy problem report bug log" },
];

/** The sections kept in the browser itself, so a paired phone has its own. The rest are the PC's. */
const PHONE_SECTIONS: ReadonlySet<SettingsTab> = new Set(["spoilers", "battle-replay", "appearance"]);

/** The sections this device can change: shared by the Settings page and quick search. */
export function settingsSections(phone: boolean = isCompanion()) {
  return phone ? SETTINGS_SECTIONS.filter((s) => PHONE_SECTIONS.has(s.id)) : SETTINGS_SECTIONS;
}
