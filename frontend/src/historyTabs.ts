/** History's views, as tabs under its title. Pure; tested by scripts/test-nav.mjs. */
export type HistoryTab = "overview" | "personal-bests" | "achievements" | "battalions" | "bookmarks";

export const HISTORY_TABS: { id: HistoryTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "personal-bests", label: "Personal Bests" },
  { id: "achievements", label: "Achievements" },
  { id: "battalions", label: "Battalions" },
  { id: "bookmarks", label: "Bookmarks" },
];

/** The view a route's tab opens: the Overview for none, for a character's stats (`stats`) and for one it doesn't know. */
export const historyTab = (tab: string | undefined): HistoryTab => HISTORY_TABS.find((t) => t.id === tab)?.id ?? "overview";
