import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// Load the real modules through the project's TS resolver, with their real dependencies.
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { heatCounts, heatLevel, heatTurns, heatUnits, DEFAULT_HEAT } = await vite.ssrLoadModule("/src/components/battle/heatmap.ts");

const unit = (key) => ({ key, name: `Unit ${key}`, class_name: "Soldier" });
const enemy = (slot, extra = {}) => ({ slot, label: `Soldier ${slot}`, class_name: "Soldier", side: "enemy", ...extra });
const step = (n, turn, units) => ({ step: n, turn, phase: 0, actor: null, target: null, units });
const item = (kind, step, turn, actor, target, extra = {}) => ({ kind, step, turn, actor, target, dealt: null, taken: null, heading: false, ...extra });

// Turn 1: a:1 at (1,1), e:1 at (2,1), e:2 at (5,5). Turn 2: a:1 attacks e:1 and kills it; e:2 is hidden in the fog until turn 2's end.
const battle = {
  units: [unit("1"), unit("2")],
  enemy_stats: { 1: enemy(1), 2: enemy(2), 3: enemy(3, { side: "ally" }), 4: enemy(4, { side: "object", name: "Breakable Wall" }) },
  map_steps: [
    step(0, 1, { "a:1": [1, 1, 20], "a:2": [0, 0, 20], "e:1": [2, 1, 10], "e:2": [5, 5, 10], "e:3": [7, 7, 10], "e:4": [9, 9, 5] }),
    step(1, 2, { "a:1": [1, 1, 20] }),
    step(2, 2, { "e:1": [2, 1, 0], "a:1": [1, 1, 12] }),
  ],
  map_presence: { "e:2": [[1, false], [3, true]] },
};
const items = [
  item("attack", 1, 2, "a:1", "e:1", { dealt: 10, taken: 8 }),
  item("attack", 1, 2, "a:1", "e:1", { dealt: 4, taken: 0 }),
  item("defeat", 2, 2, "a:1", "e:1"),
  item("fell", 2, 2, "a:2", "e:1"),
  item("attack", 2, 2, "a:1", "e:2", { dealt: 3, taken: 0 }),
];
const at = (heat, x, y) => heat.cells.find((c) => c.x === x && c.y === y)?.n ?? 0;
const count = (opts) => heatCounts(battle, items, { ...DEFAULT_HEAT, ...opts });

test("time spent counts the tile each unit ended each turn on, not walls or the fallen", () => {
  const heat = count({});
  assert.equal(at(heat, 1, 1), 2); // a:1 on turns 1 and 2
  assert.equal(at(heat, 2, 1), 1); // e:1 on turn 1 only, it was down on turn 2
  assert.equal(at(heat, 9, 9), 0); // a breakable wall
  assert.equal(heat.max, 2);
});

test("an enemy hidden in the fog of war leaves no mark", () => {
  const heat = count({});
  assert.equal(at(heat, 5, 5), 1); // seen on turn 1, hidden at the end of turn 2 (steps 1 and 2)
  const hidden = count({ turns: [2, 2], side: "enemy" });
  assert.equal(at(hidden, 5, 5), 0);
  assert.equal(heatUnits(battle).some((u) => u.id === "e:2"), true);
  // A fight at a hidden unit's tile isn't counted either.
  const fights = count({ metric: "fights" });
  assert.equal(at(fights, 5, 5), 0);
});

test("a unit that was never seen isn't offered", () => {
  const never = { ...battle, map_presence: { ...battle.map_presence, "e:3": [[0, false]] } };
  assert.equal(heatUnits(never).some((u) => u.id === "e:3"), false);
  assert.equal(heatUnits(never).some((u) => u.id === "e:4"), false);
  assert.deepEqual(heatTurns(battle), [1, 2]);
});

test("fights count both tiles, and a double attack is one fight", () => {
  const heat = count({ metric: "fights" });
  assert.equal(at(heat, 2, 1), 1);
  assert.equal(at(heat, 1, 1), 2); // a:1 fought twice: e:1 (both hits), then e:2
});

test("damage lands on the tile of whoever lost the HP", () => {
  const heat = count({ metric: "damage" });
  assert.equal(at(heat, 2, 1), 14);
  assert.equal(at(heat, 1, 1), 8);
});

test("falls count a defeat once, where the unit went down", () => {
  const heat = count({ metric: "falls" });
  assert.equal(at(heat, 2, 1), 1);
  assert.equal(at(heat, 0, 0), 1); // a:2 fell where it stood
  assert.equal(heat.total, 2);
});

test("filters: one side, one unit, a range of turns", () => {
  assert.equal(at(count({ side: "player" }), 2, 1), 0);
  assert.equal(at(count({ side: "ally" }), 7, 7), 2);
  assert.equal(at(count({ unit: "a:1" }), 1, 1), 2);
  assert.equal(at(count({ unit: "a:1" }), 2, 1), 0);
  assert.equal(at(count({ turns: [1, 1] }), 1, 1), 1);
  assert.equal(count({ metric: "damage", turns: [1, 1] }).total, 0);
});

test("shades go from 1 to 5, none for nothing", () => {
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(1, 10), 1);
  assert.equal(heatLevel(10, 10), 5);
  assert.equal(heatLevel(5, 10), 3);
});
