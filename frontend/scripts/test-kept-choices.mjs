import test from "node:test";
import assert from "node:assert/strict";
import { readKeptList, readKeptOne, readKeptSort } from "../src/keptChoices.ts";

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
