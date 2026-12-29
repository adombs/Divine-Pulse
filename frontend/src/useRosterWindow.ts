import { useNav, type Nav } from "./nav";
import { toHash } from "./routes";
import { windowOpen, windowRoute, withoutWindow, type RosterWindow } from "./rosterWindows";

/** The route this app session last opened a window at, so closing it can step back instead of adding an entry. */
let pushed: string | null = null;

/** Opens `window` over the Roster as a new history entry. */
export function openRosterWindow(nav: Nav, window: RosterWindow) {
  const route = windowRoute(nav.route, window);
  if (toHash(route) === toHash(nav.route)) return;
  pushed = toHash(route);
  nav.go(route);
}

/**
 * Whether one of the Roster's windows is open, and a setter: opening adds a history entry (rosterWindows.ts), closing
 * goes back to the Roster as it was. A window opened by a reload or a link is closed in place.
 */
export function useRosterWindow(window: RosterWindow): [boolean, (open: boolean) => void] {
  const nav = useNav();
  const open = windowOpen(nav.route, window);
  const set = (next: boolean) => {
    if (next === open) return;
    if (next) openRosterWindow(nav, window);
    else if (pushed === toHash(nav.route) && nav.canBack) {
      pushed = null;
      nav.back();
    } else {
      nav.go(withoutWindow(nav.route), { replace: true });
    }
  };
  return [open, set];
}
