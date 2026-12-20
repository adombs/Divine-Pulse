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

test("a battle's note is found too, ahead of its rows, and opens the battle", () => {
  const noted = { ...later, note: "Lost Leonie to the archer on the bridge.\nDeploy Dorothea next time." };
  const { hits, total } = searchLogs([earlier, noted], "dorothea", itemsOf);
  assert.equal(total, 4);
  assert.deepEqual(hits.map((h) => [h.battle.id, h.note ?? false]), [["b1", false], ["b2", true], ["b2", false], ["b2", false]]);
  assert.equal(hits[1].text, noted.note);
  // Every word must start a word of the note.
  assert.equal(searchLogs([noted], "archer bridge", itemsOf).hits[0].note, true);
  assert.equal(searchLogs([noted], "rcher", itemsOf).total, 0);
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

// Following one unit through a battle's log (components/battle/logUnit.ts).
const { unitRows, logPeople } = await import("../src/components/battle/logUnit.ts");
const item = (key, extra = {}) => ({ key, heading: false, actor: null, target: null, ...extra });
const heading = (key) => item(key, { heading: true });
const log = [
  heading("t1"),
  item("m1", { actor: "a:hilda" }),
  item("x1", { actor: "e:3", target: "a:claude" }),
  heading("t1e"),
  item("x2", { actor: "e:3", target: "a:raphael" }),
  heading("t2"),
  item("h1", { actor: "a:marianne", target: "a:hilda" }),
  item("lv", { actor: "a:hilda" }),
  heading("t3"),
];

test("following a unit keeps its rows, as actor or target, under the headings they fall in", () => {
  assert.deepEqual(unitRows(log, "a:hilda").map((i) => i.key), ["t1", "m1", "t2", "h1", "lv"]);
  assert.deepEqual(unitRows(log, "e:3").map((i) => i.key), ["t1", "x1", "t1e", "x2"]);
  assert.deepEqual(unitRows(log, "a:nobody"), []);
  // Nobody followed: the whole log.
  assert.equal(unitRows(log, null).length, log.length);
});

test("who can be followed: everyone the rows name, the army first, by name", () => {
  const people = new Map([
    ["a:hilda", { id: "a:hilda", name: "Hilda", army: true }],
    ["a:claude", { id: "a:claude", name: "Claude", army: true }],
    ["a:raphael", { id: "a:raphael", name: "Raphael", army: true }],
    ["a:marianne", { id: "a:marianne", name: "Marianne", army: true }],
    ["e:3", { id: "e:3", name: "Bandit", army: false }],
    ["e:9", { id: "e:9", name: "Archer", army: false }], // never in a row (still in the fog): not offered
  ]);
  assert.deepEqual(logPeople(log, people).map((p) => p.id), ["a:claude", "a:hilda", "a:marianne", "a:raphael", "e:3"]);
  // Others with one name are numbered in slot order.
  const soldiers = new Map([10, 2, 7].map((slot) => [`e:${slot}`, { id: `e:${slot}`, name: "Church Soldier", army: false }]));
  const fights = [10, 2, 7].map((slot) => item(`f${slot}`, { actor: `e:${slot}` }));
  assert.deepEqual(logPeople(fights, soldiers).map((p) => `${p.id} ${p.name}`), ["e:2 Church Soldier 1", "e:7 Church Soldier 2", "e:10 Church Soldier 3"]);
});
