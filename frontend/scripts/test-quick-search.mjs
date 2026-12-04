import assert from "node:assert/strict";
import test from "node:test";
import { findEntries, searchEntries } from "../src/quickSearch.ts";
import { toHash } from "../src/routes.ts";

// Made-up names, but for the story class, which the spoiler rule goes by.
const data = {
  characters: [{ key: "ada", name: "Ada", full_name: "Ada of Testland" }],
  classes: [{ name: "Tester" }, { name: "Emperor" }],
  crests: [{ name: "Probe" }],
  battalions: [{ name: "Probe Company" }],
  combat_arts: [{ name: "Twin Poke", weapon: "Sword" }, { name: "Twin Poke", weapon: "Lance" }],
  abilities: [{ name: "Poke Up", description: "x" }, { name: "Unused Poke", description: "On Hold" }],
  magic: [{ name: "Spark" }],
  items: [{ name: "Poke Stick", kind: "Weapon" }, { name: "Tonic", kind: "Item" }],
};
const sources = { pages: [{ id: "home", label: "Home" }, { id: "archive", label: "Archive" }], units: [{ key: "u1", name: "Bram" }], data, storyClasses: false };
const names = (found) => found.map((e) => e.name);
const hash = (query) => toHash(findEntries(searchEntries(sources), query)[0].route);

test("each result opens its own page or entry", () => {
  assert.equal(hash("archive"), "#/archive");
  assert.equal(hash("bram"), "#/roster//u1");
  assert.equal(hash("ada"), "#/archive/characters/ada");
  assert.equal(hash("tester"), "#/archive/classes/Tester");
  assert.equal(hash("probe company"), "#/archive/battalions/Probe%20Company");
  assert.equal(hash("spark"), "#/archive/magic?q=Spark");
  assert.equal(hash("poke stick"), "#/archive/weapons?q=Poke%20Stick");
  assert.equal(hash("tonic"), "#/archive/items?q=Tonic");
});

test("story classes are found only once revealed", () => {
  assert.deepEqual(findEntries(searchEntries(sources), "emperor"), []);
  assert.deepEqual(names(findEntries(searchEntries({ ...sources, storyClasses: true }), "emperor")), ["Emperor"]);
});

test("better matches come first, unused abilities and repeats are left out", () => {
  assert.deepEqual(names(findEntries(searchEntries(sources), "poke")), ["Poke Up", "Poke Stick", "Twin Poke"]);
});

test("a full name finds a character, an empty query offers the pages, and results are capped", () => {
  assert.deepEqual(names(findEntries(searchEntries(sources), "testland")), ["Ada"]);
  assert.deepEqual(names(findEntries(searchEntries(sources), " ")), ["Home", "Archive"]);
  assert.equal(findEntries(searchEntries(sources), "poke", 2).length, 2);
});

test("without the game's reference data, pages and units are still found", () => {
  assert.deepEqual(names(findEntries(searchEntries({ ...sources, data: null }), "bram")), ["Bram"]);
});
