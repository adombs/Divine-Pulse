/**
 * The people filters shared by every page that lists characters (Roster, Characters, Supports, a class's
 * "Who" tab): affiliation, current run and route. Each is "select all that apply"; nothing selected means no
 * filter. The choice is remembered and the same on every page.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { RouteId } from "./reference/supports";
import { routesOf } from "./routeRules.ts";
import { useSpoiler } from "./spoilers";

export const AFFILIATIONS = [
  "Black Eagles",
  "Blue Lions",
  "Golden Deer",
  "Ashen Wolves",
  "Church of Seiros",
  "Knights of Seiros",
  "Other",
] as const;

export type LifeStatus = "alive" | "dead";
export const LIFE_STATUSES: LifeStatus[] = ["alive", "dead"];

export interface PeopleFilters {
  affiliations: string[];
  /** Only units in the active run. */
  runOnly: boolean;
  routes: RouteId[];
  /** Alive or dead in the active run (people not in it are neither). */
  status: LifeStatus[];
}

export const NO_FILTERS: PeopleFilters = { affiliations: [], runOnly: false, routes: [], status: [] };

/** The filters a page can offer, and where each is kept. */
export type PeopleField = "affiliation" | "run" | "route" | "status";
const KEPT_AS = { affiliation: "affiliations", run: "runOnly", route: "routes", status: "status" } as const;

/** `now` with the given fields as they are in `from`; the others, set on another page perhaps, stay. */
export function withFields(now: PeopleFilters, from: PeopleFilters, fields: readonly PeopleField[]): PeopleFilters {
  return { ...now, ...Object.fromEntries(fields.map((field) => [KEPT_AS[field], from[KEPT_AS[field]]])) };
}

/** Sets the filters, or changes them from what they are now (an Undo can come after its page was left). */
type SetPeopleFilters = (next: PeopleFilters | ((now: PeopleFilters) => PeopleFilters)) => void;

export { routesOf } from "./routeRules.ts";

/** Whether a person passes the filters. `key` is the Characters page key (lowercase name, "byleth"). */
export function passes(f: PeopleFilters, p: { key: string; house: string; inRun: boolean; dead?: boolean }, opts: { ignoreRun?: boolean } = {}): boolean {
  if (f.affiliations.length && !f.affiliations.includes(p.house)) return false;
  if (f.status.length && (!p.inRun || !f.status.includes(p.dead ? "dead" : "alive"))) return false;
  if (f.runOnly && !opts.ignoreRun && !p.inRun) return false;
  if (f.routes.length && !routesOf(p.key).some((r) => f.routes.includes(r))) return false;
  return true;
}

const STORE = "divine-pulse-people-filters";

const RUN_STORE = `${STORE}-run-only`;
/** "Current run only" is on unless turned off, and only means anything while a run is loaded. */
function savedRunOnly(): boolean {
  try {
    const saved = localStorage.getItem(RUN_STORE);
    if (saved) return (JSON.parse(saved) as { loaded?: unknown }).loaded !== false;
  } catch {
    /* storage unavailable: use the default */
  }
  return true;
}

export function usePeopleFiltersState(loadedRun = false): [PeopleFilters, SetPeopleFilters] {
  const [f, setF] = useState<PeopleFilters>(() => {
    try {
      const raw = localStorage.getItem(STORE);
      const stored = raw ? JSON.parse(raw) as Partial<PeopleFilters> : {};
      const status = Array.isArray(stored.status) ? stored.status.filter((s) => LIFE_STATUSES.includes(s)) : [];
      // Byleth is under the Church of Seiros, as the game has it, so a saved "Professor" choice means that.
      const affiliations = Array.isArray(stored.affiliations) ? [...new Set(stored.affiliations.map((a) => (a === "Professor" ? "Church of Seiros" : a)))] : [];
      return { ...NO_FILTERS, ...stored, affiliations, status, runOnly: false };
    } catch {
      return NO_FILTERS;
    }
  });
  const [runOnly, setRunOnly] = useState(savedRunOnly);
  // Without a run there is nothing to narrow to, so the filter is off (and its switch disabled).
  const filters = useMemo(() => ({ ...f, runOnly: loadedRun && runOnly }), [f, loadedRun, runOnly]);
  const newest = useRef({ filters, loadedRun, runOnly });
  newest.current = { filters, loadedRun, runOnly };
  const setFilters = useCallback<SetPeopleFilters>((change) => {
    const { filters: now, loadedRun, runOnly } = newest.current;
    const next = typeof change === "function" ? change(now) : change;
    setF({ ...next, runOnly: false });
    const nextRunOnly = loadedRun ? next.runOnly : runOnly;
    newest.current = { filters: next, loadedRun, runOnly: nextRunOnly };
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...next, runOnly: false }));
      if (loadedRun) localStorage.setItem(RUN_STORE, JSON.stringify({ loaded: nextRunOnly }));
    } catch {
      /* storage unavailable: filters just aren't remembered */
    }
    setRunOnly(nextRunOnly);
  }, []);
  return [filters, setFilters];
}

/** Whether a run is loaded, so the "Current run only" filter can be offered. */
export const RunLoadedContext = createContext(false);

export const PeopleFiltersContext = createContext<[PeopleFilters, SetPeopleFilters]>([NO_FILTERS, () => {}]);
export function usePeopleFilters(): [PeopleFilters, SetPeopleFilters] {
  const [filters, setFilters] = useContext(PeopleFiltersContext);
  const [showRoutes] = useSpoiler("recruitment");
  // A previously selected route must not invisibly filter people when its spoilers are hidden.
  const effective = useMemo(() => showRoutes ? filters : { ...filters, routes: [] }, [filters, showRoutes]);
  return [effective, setFilters];
}
