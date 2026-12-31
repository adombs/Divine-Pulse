import assert from "node:assert/strict";
import test from "node:test";
import { findEntries, rememberPick, searchBattles, searchEntries } from "../src/quickSearch.ts";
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

test("with nothing typed, recent picks come first, then the pages", () => {
  const entries = searchEntries(sources);
  const pick = (recent, query) => rememberPick(recent, findEntries(entries, query)[0]);
  let recent = pick([], "home");
  recent = pick(recent, "bram");
  recent = pick(recent, "tester");
  recent = pick(recent, "home");  // picked again: first, once
  assert.deepEqual(names(findEntries(entries, "", 30, recent)), ["Home", "Tester", "Bram", "Archive"]);
  for (const query of ["ada", "spark", "tonic", "probe", "archive"]) recent = pick(recent, query);
  assert.equal(recent.length, 5);
  assert.deepEqual(names(findEntries(entries, "", 30, recent)), ["Archive", "Probe", "Tonic", "Spark", "Ada", "Home"]);
});

test("a recent pick that can't be found now is left out", () => {
  const recent = ["Roster #/roster//u1", "Class #/archive/classes/Emperor", "Page #/archive"];
  const now = searchEntries({ ...sources, units: [] });
  assert.deepEqual(names(findEntries(now, "", 30, recent)), ["Archive", "Home"]);
});

test("the Roster's windows are found by name while the run has units", () => {
  const found = findEntries(searchEntries(sources), "before battle");
  assert.equal(found[0].kind, "Roster window");
  assert.equal(toHash(found[0].route), "#/roster/before-battle");
  assert.equal(toHash(findEntries(searchEntries(sources), "armory")[0].route), "#/roster/armory");
  assert.deepEqual(findEntries(searchEntries({ ...sources, units: [] }), "armory"), []);
});

test("recorded battles, runs and Settings sections are found", () => {
  const battles = searchBattles([
    { id: "b1", started_at: "2026-12-01T10:00:00Z", ended_at: "x", turn: 9 },
    { id: "b2", started_at: "2026-12-12T10:00:00Z", ended_at: "x", turn: 1 },
    { id: "live", started_at: "2026-12-13T10:00:00Z", ended_at: null, active: true, turn: 3 },
  ], (id) => ({ b1: "Chapter 4: Oil and Water", b2: "Magdred Ambush" })[id], "en-US");
  // Newest first, unfinished left out, turns and date in the detail line.
  assert.deepEqual(battles, [
    { id: "b2", title: "Magdred Ambush", detail: "1 turn · Dec 12, 2026" },
    { id: "b1", title: "Chapter 4: Oil and Water", detail: "9 turns · Dec 1, 2026" },
  ]);
  const withRun = {
    ...sources,
    pages: [...sources.pages, { id: "runs", label: "Runs" }, { id: "settings", label: "Settings" }],
    battles,
    runs: [{ id: "vw-2", name: "Verdant Wind #2" }],
  };
  const first = (query) => findEntries(searchEntries(withRun), query)[0];
  assert.equal(toHash(first("oil and").route), "#/battle/b1");
  assert.equal(first("magdred").detail, "1 turn · Dec 12, 2026");
  assert.equal(toHash(first("verdant").route), "#/runs//vw-2");
  assert.equal(toHash(first("game saves").route), "#/settings/saves");
  // A section is found by what it holds.
  assert.equal(toHash(first("text size").route), "#/settings/appearance");
});

test("runs and Settings sections are found only while their page can be opened", () => {
  const kinds = new Set(searchEntries({ ...sources, runs: [{ id: "r", name: "Run" }] }).map((e) => e.kind));
  assert.equal(kinds.has("Run"), false);
  assert.equal(kinds.has("Settings"), false);
});

test("a paired phone finds only the Settings sections it keeps itself", () => {
  const settings = () => searchEntries({ ...sources, pages: [{ id: "settings", label: "Settings" }] }).filter((e) => e.kind === "Settings").map((e) => e.route.tab);
  assert.equal(settings().length, 9);
  globalThis.location = { hostname: "192.168.1.50" };
  try {
    assert.deepEqual(settings(), ["spoilers", "battle-replay", "appearance"]);
  } finally { delete globalThis.location; }
});

test("quick search opens Compare classes in the Archive", () => {
  assert.equal(hash("compare classes"), "#/archive/classes?q=compare");
  assert.deepEqual(names(findEntries(searchEntries({ ...sources, pages: [{ id: "home", label: "Home" }] }), "compare classes")), []);
});

test("Settings sections are found by the settings they hold, not by look-alike words", () => {
  const all = searchEntries({ ...sources, pages: [...sources.pages, { id: "settings", label: "Settings" }] });
  const first = (query) => findEntries(all, query)[0]?.name;
  assert.equal(first("text size"), "Appearance");
  assert.equal(first("color blind"), "Appearance");
  assert.equal(first("where i left"), "Appearance");
  assert.equal(first("problem report"), "About");
  assert.equal(first("launch with game"), "General");
  assert.deepEqual(names(findEntries(all, "back up")), ["Game Saves", "Storage"]);
  assert.equal(first("weapons"), "Weapons");
});

test("look-alikes are offered for a typo only", () => {
  const entries = [{ kind: "Gambit", name: "Stride", route: { page: "archive" } }, { kind: "Art", name: "Strike", route: { page: "archive" } }];
  assert.deepEqual(names(findEntries(entries, "stride")), ["Stride"]);
  assert.deepEqual(names(findEntries(entries, "strideo")), ["Stride"]);
  assert.deepEqual(names(findEntries(entries, "stryke")), ["Strike"]);
});

test("achievements are found by name and by what they ask for, while History can be opened", () => {
  const achievements = [{ id: "level-20", title: "Seasoned", goal: "Have a unit reach level 20." }];
  const withHistory = { ...sources, pages: [...sources.pages, { id: "history", label: "History" }], achievements };
  for (const query of ["seasoned", "level 20"]) {
    const [first] = findEntries(searchEntries(withHistory), query);
    assert.deepEqual([first.kind, first.name, first.detail, toHash(first.route)], ["Achievement", "Seasoned", "Have a unit reach level 20.", "#/history/achievements/level-20"]);
  }
  assert.equal(findEntries(searchEntries({ ...withHistory, data: null }), "seasoned").length, 1);
  assert.deepEqual(findEntries(searchEntries({ ...sources, achievements }), "seasoned"), []);
});
