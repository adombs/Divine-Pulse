import test from "node:test";
import assert from "node:assert/strict";
import { MIN_QUERY, queryWords, rowBeat, searchLogs } from "../src/logSearch.ts";

const row = (key, text, extra = {}) => ({ key, t: 10, turn: 2, kind: "attack", text, heading: false, detail: null, undoneBy: null, ...extra });
const battle = (id, day, items) => ({ id, started_at: `2026-01-${day}T10:00:00Z`, items });
const itemsOf = (b) => b.items;

const later = battle("b2", "02", [
  row("b0l0", "Dorothea attacked Brigand 3."),
  row("b0e0", "Dorothea reached level 12.", { kind: "level_up", turn: 4 }),
  row("b0l1", "Began enemy phase.", { kind: "phase", heading: true }),
]);
const earlier = battle("b1", "01", [
  row("b0l0", "Linhardt used a Vulnerary.", { kind: "item", detail: "Vulnerary" }),
  row("b1l0", "Dorothea attacked Thief 1.", { undoneBy: 0 }),
  row("pulse1", "Turned back to turn 3.", { kind: "pulse" }),
]);

test("finds a unit's rows in every battle, in the order fought", () => {
  const { hits, total } = searchLogs([later, earlier], "dorothea", itemsOf);
  assert.equal(total, 3);
  assert.deepEqual(hits.map((h) => `${h.battle.id}:${h.key}`), ["b1:b1l0", "b2:b0l0", "b2:b0e0"]);
  assert.equal(hits[0].undone, true, "rows a Divine Pulse undid are found, and say so");
});

test("event kinds, items and word starts; every word must match", () => {
  assert.deepEqual(searchLogs([earlier, later], "divine pulse", itemsOf).hits.map((h) => h.key), ["pulse1"]);
  assert.deepEqual(searchLogs([earlier, later], "level up", itemsOf).hits.map((h) => h.key), ["b0e0"]);
  assert.deepEqual(searchLogs([earlier, later], "vulner", itemsOf).hits.map((h) => h.key), ["b0l0"]);
  assert.equal(searchLogs([earlier, later], "dorothea thief", itemsOf).total, 1);
  assert.equal(searchLogs([earlier, later], "rothea", itemsOf).total, 0, "a word matches from its start only");
  assert.equal(searchLogs([earlier, later], "DOROTHÉA", itemsOf).total, 3, "case and accents are ignored");
});

test("phase headings are not results, and short queries search nothing", () => {
  assert.equal(searchLogs([later], "enemy phase", itemsOf).total, 0);
  assert.equal("d".length < MIN_QUERY, true);
  assert.deepEqual(queryWords(" d "), []);
  assert.equal(searchLogs([later], "d", itemsOf).total, 0);
});

test("the first `limit` hits, with the total of every match", () => {
  const many = battle("b9", "09", Array.from({ length: 120 }, (_, i) => row(`b0l${i}`, `Edelgard attacked Soldier ${i}.`)));
  const { hits, total } = searchLogs([many], "edelgard", itemsOf, 50);
  assert.equal(total, 120);
  assert.equal(hits.length, 50);
  assert.equal(hits.at(-1).key, "b0l49");
});

test("a row opens the replay at its own beat, or at the action before it", () => {
  const rows = [
    { key: "b0l0", beat: null },
    { key: "b0l1", beat: 4 },
    { key: "b0e0", beat: null },
    { key: "b0l2", beats: [7, 8], beat: 7 },
  ];
  assert.equal(rowBeat(rows, "b0l1"), 4);
  assert.equal(rowBeat(rows, "b0e0"), 4, "a level-up opens at the action it came from");
  assert.equal(rowBeat(rows, "b0l2"), 7, "a merged double hit opens at its first hit");
  assert.equal(rowBeat(rows, "b0l0"), null);
  assert.equal(rowBeat(rows, "missing"), null);
});
