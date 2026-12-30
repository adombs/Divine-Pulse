/**
 * Routes a character can be fielded on in Part II (Characters page key). From the recruitment notes: the
 * house leaders (and Hubert and Dedue) stay with their own route; Jeritza only joins in Crimson Flower; Gilbert joins in
 * Azure Moon; Seteth, Flayn, Catherine and Cyril side with the church, so never on Crimson Flower; Rhea is only
 * an ally on Silver Snow; Hilda never joins on Crimson Flower. Everyone else can be recruited onto any route. Pure, for the People filters (filters.ts)
 * and the Roster's Recruitment window (recruitment.ts).
 */
import type { RouteId } from "./reference/supports";

/** Every Part II route, in the order reference/supports.ts `ROUTES` lists them. */
export const ROUTE_IDS: readonly RouteId[] = ["cf", "ss", "am", "vw"];

const ONLY_ON: Record<string, RouteId[]> = {
  edelgard: ["cf"],
  hubert: ["cf"],
  jeritza: ["cf"],
  dimitri: ["am"],
  dedue: ["am"],
  gilbert: ["am"],
  claude: ["vw"],
  rhea: ["ss"],
};
const NEVER_ON: Record<string, RouteId[]> = { seteth: ["cf"], flayn: ["cf"], catherine: ["cf"], cyril: ["cf"], hilda: ["cf"] };

export function routesOf(key: string): RouteId[] {
  if (ONLY_ON[key]) return ONLY_ON[key];
  if (NEVER_ON[key]) return ROUTE_IDS.filter((r) => !NEVER_ON[key].includes(r));
  return [...ROUTE_IDS];
}
