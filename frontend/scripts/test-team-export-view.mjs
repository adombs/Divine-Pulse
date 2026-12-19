import test from "node:test";
import assert from "node:assert/strict";
import { readTeamExportView } from "../src/teamExportView.ts";

const ORDERS = ["name:asc", "bst:desc", "joined:asc"];
const read = (saved, keys = ["byleth", "edelgard", "hubert"]) =>
  readTeamExportView(saved === undefined ? null : JSON.stringify(saved), keys, ORDERS, "joined:asc");

test("nothing saved, or something unreadable: the join order with everyone in", () => {
  assert.deepEqual(read(undefined), { orderBy: "joined:asc", placed: null, left: [] });
  assert.deepEqual(readTeamExportView("{oops", ["a"], ORDERS, "joined:asc"), { orderBy: "joined:asc", placed: null, left: [] });
});

test("an order option and the units left out come back", () => {
  assert.deepEqual(read({ orderBy: "bst:desc", placed: ["hubert"], left: ["hubert"] }), { orderBy: "bst:desc", placed: null, left: ["hubert"] });
});

test("a hand-arranged order comes back, gaps kept, without units who left", () => {
  assert.deepEqual(read({ orderBy: "custom", placed: ["hubert", null, "gone", "byleth"], left: ["gone", "edelgard"] }), {
    orderBy: "custom",
    placed: ["hubert", null, null, "byleth"],
    left: ["edelgard"],
  });
});

test("an order that no longer exists, or a custom one with nobody left in it, falls back", () => {
  assert.deepEqual(read({ orderBy: "height:asc", left: "x" }), { orderBy: "joined:asc", placed: null, left: [] });
  assert.deepEqual(read({ orderBy: "custom", placed: ["gone", 4] }), { orderBy: "joined:asc", placed: null, left: [] });
});

// Saving the exported pictures and videos (exporting/save.ts) runs with the Team export tests, from its own file.
import "./test-export-save.mjs";
