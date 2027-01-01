import test from "node:test";
import assert from "node:assert/strict";
import { changeKept, readKeptList, readKeptName, readKeptOne, readKeptSort, tellKept, watchKept } from "../src/keptChoices.ts";
import { openingTab } from "../src/battleTab.ts";

const WEAPONS = ["Sword", "Lance", "Axe"];

test("nothing saved, or something unreadable: no filters", () => {
  assert.deepEqual(readKeptList(null, WEAPONS), []);
  assert.deepEqual(readKeptList("{oops", WEAPONS), []);
  assert.deepEqual(readKeptList('"Sword"', WEAPONS), []);
});

test("saved filters come back in the list's order, without ones that no longer exist", () => {
  assert.deepEqual(readKeptList(JSON.stringify(["Axe", "Bow", "Sword"]), WEAPONS), ["Sword", "Axe"]);
});

test("one saved value comes back only while it still exists", () => {
  const ranks = ["E", "D", "C"];
  assert.equal(readKeptOne(JSON.stringify("D"), ranks, null), "D");
  assert.equal(readKeptOne(JSON.stringify("S"), ranks, null), null);
  assert.equal(readKeptOne("null", ranks, null), null);
  assert.equal(readKeptOne("{oops", ranks, "E"), "E");
});

test("a saved sort comes back while its column exists", () => {
  const columns = ["name", "hp", "str"];
  const fallback = { key: "name", dir: 1 };
  assert.deepEqual(readKeptSort(JSON.stringify({ key: "hp", dir: -1 }), columns, fallback), { key: "hp", dir: -1 });
  assert.deepEqual(readKeptSort(JSON.stringify({ key: "gone", dir: -1 }), columns, fallback), fallback);
  assert.deepEqual(readKeptSort(JSON.stringify({ key: "hp", dir: 2 }), columns, fallback), fallback);
  assert.deepEqual(readKeptSort("[]", columns, fallback), fallback);
  assert.deepEqual(readKeptSort(null, columns, fallback), fallback);
  assert.deepEqual(readKeptSort("{oops", columns, fallback), fallback);
});

test("a recorded battle opens on the tab last chosen; links and the live battle open as before", () => {
  const kept = JSON.stringify("more");
  assert.equal(openingTab({ at: null, fell: null, recording: true, raw: kept }), "more");
  assert.equal(openingTab({ at: null, fell: null, recording: true, raw: JSON.stringify("gone") }), "overview");
  assert.equal(openingTab({ at: null, fell: null, recording: true, raw: null }), "overview");
  assert.equal(openingTab({ at: null, fell: null, recording: false, raw: kept }), "overview");
  assert.equal(openingTab({ at: "felix", fell: null, recording: true, raw: kept }), "units");
  assert.equal(openingTab({ at: "felix", fell: "felix", recording: true, raw: kept }), "overview");
});

test("a kept name reads back as text, and anything else as none", () => {
  assert.equal(readKeptName(JSON.stringify("Wyvern Lord")), "Wyvern Lord");
  assert.equal(readKeptName(null), "");
  assert.equal(readKeptName("not json"), "");
  assert.equal(readKeptName(JSON.stringify(3)), "");
});

test("a choice reaches whatever shows it now, such as the page opened again before an Undo", () => {
  const left = [], now = [], other = [];
  const leave = watchKept("filters", (v) => left.push(v));
  watchKept("filters", (v) => now.push(v));
  watchKept("sort", (v) => other.push(v));
  leave();
  tellKept("filters", ["Sword"]);
  tellKept("nothing-shows-this", 1);
  assert.deepEqual([left, now, other], [[], [["Sword"]], []]);
});

test("an Undo after its page was left puts back only its own part, and keeps what was chosen since", (t) => {
  const read = (raw) => ({ sort: "newest", filters: [], ...JSON.parse(raw ?? "{}") });
  const left = { sort: "newest", filters: [] };
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => before ? Object.defineProperty(globalThis, "localStorage", before) : delete globalThis.localStorage);
  let stored = JSON.stringify({ sort: "longest", filters: [] });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => stored } });
  assert.deepEqual(changeKept("view", read, left, { filters: ["Paralogue"] }), { sort: "longest", filters: ["Paralogue"] });
  // Nothing stored: the page's own last choices.
  stored = null;
  assert.deepEqual(changeKept("view", read, { sort: "turns", filters: [] }, { filters: ["Paralogue"] }), { sort: "turns", filters: ["Paralogue"] });
});
