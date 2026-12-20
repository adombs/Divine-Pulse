/**
 * The active run's next main-story chapter, and how the player's other runs did in it, from GET /battles/records.
 * Only the player's own past clears are listed, so it names nothing they haven't played. Pure, so it is tested on its
 * own (scripts/test-battle-records.mjs); Before battle shows it.
 */
import type { BattleSummary, RunRoute } from "./api";

export interface NextChapterClears {
  chapter: number;
  /** Other runs' clears of it, fewest turns first (then fastest). */
  clears: BattleSummary[];
  /** How many runs those clears come from. */
  runs: number;
}

const PART_TWO_ROUTES = ["cf", "am", "vw", "ss"];

/** The Part II routes a run (or a record, which carries its run's route or house) can be on. */
function routesOf(route: string | null): string[] {
  switch (route) {
    case "black-eagles": return ["cf", "ss"];
    case "blue-lions": return ["am"];
    case "golden-deer": return ["vw"];
    default: return route && PART_TWO_ROUTES.includes(route) ? [route] : PART_TWO_ROUTES;
  }
}

/** The one route a run or record is on, when its route or house settles it; null otherwise. */
function routeCode(route: string | null): string | null {
  const left = routesOf(route);
  return left.length === 1 ? left[0] : null;
}

/**
 * The chapter after the run's last main-story battle, with other runs' clears of it. From chapter 12 on, where the
 * routes part, only clears on a route the run can be on count. Null before the run's first main battle, past the end,
 * or when nobody has cleared it in another run. `chapterOf` is scenarios.ts' missionChapter.
 */
export function nextChapterClears(
  run: { id: string; route: RunRoute | null; last_chapter: { scenario: number } | null },
  records: readonly BattleSummary[],
  chapterOf: (scenario: number, route: string | null) => number | undefined,
): NextChapterClears | null {
  if (!run.last_chapter) return null;
  const current = chapterOf(run.last_chapter.scenario, routeCode(run.route));
  if (current === undefined) return null;
  const chapter = current + 1;
  const routes = routesOf(run.route);
  const clears = records
    .filter((r) => r.run_id !== run.id && r.quest === null && chapterOf(r.scenario, routeCode(r.route)) === chapter
      && (chapter < 12 || routesOf(r.route).some((x) => routes.includes(x))))
    .sort((a, b) => a.turn - b.turn || a.seconds - b.seconds || a.started_at.localeCompare(b.started_at));
  return clears.length ? { chapter, clears, runs: new Set(clears.map((c) => c.run_id)).size } : null;
}
