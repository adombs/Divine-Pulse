/**
 * The Roster's windows have addresses: each is the Roster route with its own `tab` (#/roster/armory, or
 * #/roster/armory/<unit> with a unit picked), so Back closes it, a link out of it and Back return to it, a reload
 * reopens it, and quick search finds it. useRosterWindow (useRosterWindow.ts) opens and closes one.
 */
import { isCompanion } from "./companion.ts";
import type { Route } from "./routes.ts";

export type RosterWindow = "armory" | "before-battle" | "recruitment" | "compare-units" | "fallen" | "team-plan" | "export-team";

/** Each window and its name, in the order quick search lists them. */
export const ROSTER_WINDOWS: readonly { id: RosterWindow; label: string }[] = [
  { id: "before-battle", label: "Before battle" },
  { id: "compare-units", label: "Compare units" },
  { id: "team-plan", label: "Team plan" },
  { id: "recruitment", label: "Recruitment" },
  { id: "armory", label: "Armory" },
  { id: "fallen", label: "See how they fell" },
  { id: "export-team", label: "Export Team" },
];

/** The windows this device has: a paired phone or tablet leaves out Export Team, as it does the replay's export. */
export function rosterWindows(phone: boolean = isCompanion()) {
  return phone ? ROSTER_WINDOWS.filter((w) => w.id !== "export-team") : ROSTER_WINDOWS;
}

/** The route with `window` open over the Roster, keeping the picked unit. */
export function windowRoute(route: Route, window: RosterWindow): Route {
  return { page: "roster", tab: window, ...(route.page === "roster" && route.id ? { id: route.id } : {}) };
}

/** The Roster route without a window, keeping the picked unit. */
export function withoutWindow(route: Route): Route {
  return { page: "roster", ...(route.id ? { id: route.id } : {}) };
}

/** Whether `window` is open on this route. */
export function windowOpen(route: Route, window: RosterWindow): boolean {
  return route.page === "roster" && route.tab === window;
}
