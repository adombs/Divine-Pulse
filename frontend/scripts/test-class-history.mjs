import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { classHistory } = await vite.ssrLoadModule("/src/components/character/classHistory.ts");

let n = 0;
const battle = (units, extra = {}) => {
  n += 1;
  const day = String(n).padStart(2, "0");
  return { id: `b${n}`, started_at: `2026-01-${day}T10:00:00Z`, ended_at: `2026-01-${day}T10:30:00Z`, active: false, units, ...extra };
};
const as = (className, extra = {}) => ({ key: "felix", name: "Felix", class_name: className, ...extra });

test("each class a unit was in, oldest first, with its first and last battle and how many", () => {
  n = 0;
  const battles = [
    battle([as("Noble")]),
    battle([as("Noble")]),
    battle([{ key: "ashe", name: "Ashe", class_name: "Archer" }]),
    battle([as("Myrmidon")]),
    battle([as("Mercenary")]),
    battle([as("Mercenary")]),
  ];
  const stints = classHistory([...battles].reverse(), "felix");
  assert.deepEqual(stints.map((s) => [s.className, s.first.id, s.last.id, s.battles]), [
    ["Noble", "b1", "b2", 2],
    ["Myrmidon", "b4", "b4", 1],
    ["Mercenary", "b5", "b6", 2],
  ]);
});

test("going back to a class is a new stint; guests, unfinished battles and unread classes are left out", () => {
  n = 0;
  const battles = [
    battle([as("Monk")]),
    battle([as("Priest", { guest: true })]),
    battle([as("Priest")]),
    battle([as("")]),
    battle([as("Monk")]),
    battle([as("Bishop")], { active: true, ended_at: null }),
  ];
  assert.deepEqual(classHistory(battles, "felix").map((s) => [s.className, s.battles]), [["Monk", 1], ["Priest", 1], ["Monk", 1]]);
  assert.deepEqual(classHistory(battles, "nobody"), []);
});
