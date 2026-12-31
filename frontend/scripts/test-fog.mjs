import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// Load the real modules through the project's TS resolver, with their real dependencies.
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { boardNow } = await vite.ssrLoadModule("/src/components/battle/map.ts");
const { enemies, seenEnemies } = await vite.ssrLoadModule("/src/components/battle/model.ts");

const enemy = (slot, x, extra = {}) => ({ slot, label: `Soldier ${slot}`, class_name: "Soldier", level: 5, max_hp: 30, hp: 30, combats: 0, defeats: 0, on_map: true, x, y: 1, side: "enemy", ...extra });
const battle = {
  units: [],
  enemy_stats: { 1: enemy(1, 1), 2: enemy(2, 2, { fogged: true }), 3: enemy(3, 3, { hp: 0, on_map: false }) },
};

test("an enemy in the fog of war isn't drawn on the map or listed", () => {
  assert.deepEqual(boardNow(battle).pieces.map((p) => p.id).sort(), ["e:1", "e:3"]);
  assert.deepEqual(seenEnemies(battle).map((e) => e.slot), [1, 3]);
});

test("it is still one of the battle's units", () => {
  assert.deepEqual(enemies(battle).map((e) => e.slot), [1, 2, 3]);
});

test("a replay leaves units out while they're in the fog, unless asked to keep them", async () => {
  const { frames, foggedAt } = await vite.ssrLoadModule("/src/components/battle/map.ts");
  const steps = [
    { step: 0, turn: 1, phase: 0, units: { "a:me": [1, 1, 30], "e:2": [5, 5, 30] } },
    { step: 1, turn: 1, phase: 0, units: { "a:me": [2, 1, 30] } },
    { step: 2, turn: 1, phase: 1, units: { "e:2": [4, 5, 30] } },
  ];
  const fog = { "e:2": [[0, true], [2, false]] };
  assert.deepEqual(frames(steps, {}, fog).map((f) => [...f.keys()].sort()), [["a:me"], ["a:me"], ["a:me", "e:2"]]);
  const kept = frames(steps, {}, fog, true);
  assert.deepEqual(kept[1].get("e:2"), [5, 5, 30]);
  assert.deepEqual([0, 1, 2].map((i) => [...foggedAt(fog, i)]), [["e:2"], ["e:2"], []]);
  // A recording from before fog was kept apart has no marks: everyone stays.
  assert.equal(frames(steps)[0].size, 2);
});
