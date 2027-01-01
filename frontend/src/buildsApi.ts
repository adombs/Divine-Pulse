/** The server's side of the shelf of builds (/api/builds). */
import { request, type UnitPlan } from "./api";
import type { Build } from "./builds";

export const buildsApi = {
  list: () => request<{ builds: Build[] }>("GET", "/builds").then((r) => r.builds),
  add: (name: string, plan: UnitPlan) => request<Build>("POST", "/builds", { name, plan }),
  /** Renames or replaces one; one that was deleted comes back. */
  set: ({ id, name, plan }: Build) => request<Build>("PUT", `/builds/${encodeURIComponent(id)}`, { name, plan }),
  remove: (id: string) => request<void>("DELETE", `/builds/${encodeURIComponent(id)}`),
};
