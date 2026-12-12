import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const t = await vite.ssrLoadModule("/src/components/battle/chartTable.ts");

const names = { a: "Unit A", b: "Unit B", c: "Unit C", d: "Unit D" };
const name = (id) => names[id] ?? "A unit";
const DEALT = { label: "Dealt" };
const TAKEN = { label: "Taken" };

test("a per-turn chart's table has a row for each turn and a column for each series", () => {
  const table = t.turnTable([{ turn: 1, values: [10, 2] }, { turn: 2, values: [0, 7] }], [DEALT, TAKEN]);
  assert.deepEqual(table.head, ["Turn", "Dealt", "Taken"]);
  assert.deepEqual(table.body, [["1", "10", "2"], ["2", "0", "7"]]);
});

test("a per-unit table keeps the chart's order, uses its notes and totals several series", () => {
  assert.deepEqual(t.unitTable([{ id: "a", values: [4], of: 30, note: "4 / 30" }], [{ label: "HP" }]).body, [[{ unit: "a" }, "4 / 30"]]);
  assert.deepEqual(t.unitTable([{ id: "a", values: [16 / 3] }], [DEALT]).body, [[{ unit: "a" }, "5.3"]], "fractions to one decimal");
  const used = t.unitTable([{ id: "b", values: [3, 1, 0] }, { id: "a", values: [1, 0, 2] }], [{ label: "Weapon attacks" }, { label: "Spells" }, { label: "Items" }]);
  assert.deepEqual(used.head, ["Unit", "Weapon attacks", "Spells", "Items", "Total"]);
  assert.deepEqual(used.body, [[{ unit: "b" }, "3", "1", "0", "4"], [{ unit: "a" }, "1", "0", "2", "3"]]);
});

test("a mirrored chart's table reads the right-hand side first, as its legend does", () => {
  const table = t.mirrorTable([{ id: "a", left: 3, right: 12 }], TAKEN, DEALT);
  assert.deepEqual(table.head, ["Unit", "Dealt", "Taken"]);
  assert.deepEqual(table.body, [[{ unit: "a" }, "12", "3"]]);
});

test("per-turn summaries add up sums and follow levels", () => {
  const rows = [{ turn: 1, values: [10, 0] }, { turn: 2, values: [40, 0] }, { turn: 3, values: [5, 0] }];
  assert.equal(t.turnSummary(rows, [DEALT, TAKEN]), "Turns 1 to 3. Dealt: 55 in all, most on turn 2 (40). Taken: none.");
  const board = [{ turn: 1, values: [10] }, { turn: 2, values: [6] }, { turn: 3, values: [7] }];
  assert.equal(t.turnSummary(board, [{ label: "Yours" }], "level"), "Turns 1 to 3. Yours: 10 on turn 1, 7 on turn 3, lowest 6 on turn 2.");
  assert.equal(t.turnSummary(board.slice(0, 2), [{ label: "Yours" }], "level"), "Turns 1 to 2. Yours: 10 on turn 1, 6 on turn 2.", "no lowest when it's an end");
  assert.equal(t.turnSummary([{ turn: 1, values: [10] }, { turn: 2, values: [9] }, { turn: 3, values: [9] }], [{ label: "Yours" }], "level"), "Turns 1 to 3. Yours: 10 on turn 1, 9 on turn 3.", "no lowest when it ends there");
  assert.equal(t.turnSummary([], [DEALT]), "No turns.");
});

test("per-unit summaries name the first three, in the chart's order", () => {
  const rows = ["a", "b", "c", "d"].map((id, i) => ({ id, values: [9 - i] }));
  assert.equal(t.unitSummary(rows, [{ label: "Killed" }], name), "4 units: Unit A 9, Unit B 8, Unit C 7 and 1 more.");
  assert.equal(t.unitSummary([{ id: "a", values: [4], note: "4 / 30" }], [{ label: "HP" }], name), "1 unit: Unit A 4 / 30.");
  assert.equal(t.unitSummary([{ id: "x", values: [1, 2] }], [DEALT, TAKEN], name), "1 unit: A unit 3.");
});

test("a mirrored summary names who has most on each side", () => {
  const rows = [{ id: "a", left: 3, right: 12 }, { id: "b", left: 9, right: 4 }];
  assert.equal(t.mirrorSummary(rows, TAKEN, DEALT, name), "2 units. Most dealt: Unit A 12. Most taken: Unit B 9.");
  assert.equal(t.mirrorSummary([{ id: "a", left: 0, right: 2 }], TAKEN, DEALT, name), "1 unit. Most dealt: Unit A 2. None taken.");
});
