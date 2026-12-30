import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { carriersByName, leadersByBattalion } from "../src/archiveRun.ts";
import { canLead } from "../src/reference/battalionAuthority.ts";
import { livingUnits, onRoster, rosterUnits } from "../src/roster.ts";
import { readHiddenColumns, readRosterView } from "../src/rosterView.ts";
import { computeEbst, DEFAULT_CONFIG, fmtEbst } from "../src/ebst.ts";

const fallback = { sort: { key: "ebst", dir: -1 }, mode: "displayed" };
const read = (saved) => readRosterView(saved, ["name", "ebst", "str"], fallback);

test("the Roster opens the way it was left", () => {
  const left = { sort: { key: "str", dir: 1 }, mode: "base" };
  assert.deepEqual(read(JSON.stringify(left)), left);
});

test("a missing column or unreadable view falls back to the default", () => {
  assert.deepEqual(read(JSON.stringify({ sort: { key: "gone", dir: 1 }, mode: "base" })), { sort: fallback.sort, mode: "base" });
  for (const raw of [null, "nope", "{}", "3"]) assert.deepEqual(read(raw), fallback);
});

const death = { battle_id: null, battle_name: "", scenario: null, turn: null, step: null, t: null, manual: false };

test("the Roster shows the army and the dead, not units that left alive", () => {
  const units = [
    { key: "a", in_army: true, death: null },
    { key: "b", in_army: false, death: null },
    { key: "c", in_army: false, death },
    { key: "d", in_army: true, death },
  ];
  assert.deepEqual(rosterUnits(units).map((u) => u.key), ["a", "c", "d"]);
});

test("the server's on_roster wins, and older servers' units are all on the Roster", () => {
  assert.equal(onRoster({ on_roster: false, in_army: true }), false);
  assert.equal(onRoster({ on_roster: true, in_army: false }), true);
  assert.equal(onRoster({}), true);
  assert.equal(onRoster({ in_army: false }), false);
});

// eBST: the number the Roster sorts by (ebst.ts).
const values = { hp: 30, mv: 5, str: 20, mag: 8, dex: 12, spd: 14, lck: 6, def: 10, res: 4, cha: 9 };
const ebst = (cfg) => computeEbst(values, { ...DEFAULT_CONFIG, ...cfg });

test("eBST: the default is HP, the higher offense, the higher defense and Spd, averaged", () => {
  const r = ebst({});
  assert.equal(r.ebst, (30 + 20 + 10 + 14) / 4);
  assert.deepEqual([...r.used].sort(), ["def", "hp", "spd", "str"]);
  assert.equal(fmtEbst(r.ebst), "18.5");
});

test("eBST: each offense and defense type picks its stat", () => {
  assert.equal(ebst({ offense: "magical", defense: "magical", stats: [] }).ebst, (8 + 4) / 2);
  assert.equal(ebst({ offense: "physical", defense: "physical", stats: [] }).ebst, (20 + 10) / 2);
  const flex = ebst({ offense: "flex", defense: "flex", stats: [] });
  assert.equal(flex.ebst, ((20 + 8) / 2 + (10 + 4) / 2) / 2);
  assert.deepEqual([...flex.used].sort(), ["def", "mag", "res", "str"]);
  // Auto takes Str on a tie.
  assert.deepEqual([...computeEbst({ ...values, mag: 20 }, { ...DEFAULT_CONFIG, stats: [] }).used].sort(), ["def", "str"]);
});

test("eBST: toggled stats, in any order, and missing values count as 0", () => {
  assert.equal(ebst({ stats: ["cha", "lck", "mv", "dex"] }).ebst, (20 + 10 + 5 + 12 + 6 + 9) / 6);
  assert.equal(computeEbst({ str: 10, def: 6 }, { ...DEFAULT_CONFIG, stats: ["hp"] }).ebst, (10 + 6 + 0) / 3);
});

test("eBST: multipliers weigh the picked stats, Flex has its own, and all zero gives 0", () => {
  // Auto picked Str and Def, so their multipliers apply; Mag's doesn't.
  assert.equal(ebst({ stats: [], multipliers: { str: 3, mag: 10 } }).ebst, (20 * 3 + 10) / 4);
  assert.equal(ebst({ offense: "flex", stats: [], multipliers: { off_flex: 2, str: 10 } }).ebst, (14 * 2 + 10) / 3);
  assert.equal(ebst({ stats: ["spd"], multipliers: { spd: 0 } }).ebst, (20 + 10) / 2);
  assert.equal(ebst({ stats: [], multipliers: { str: 0, def: 0 } }).ebst, 0);
});

test("the Roster's hidden columns: known ones once, never all of them", () => {
  const cols = ["hp", "mv", "cha", "ebst"];
  assert.deepEqual(readHiddenColumns(JSON.stringify(["cha", "mv", "mv", "speed"]), cols), ["mv", "cha"]);
  assert.deepEqual(readHiddenColumns(JSON.stringify(cols), cols), []);
  assert.deepEqual(readHiddenColumns("not json", cols), []);
  assert.deepEqual(readHiddenColumns(JSON.stringify({ mv: true }), cols), []);
  assert.deepEqual(readHiddenColumns(null, cols), []);
  // Luck starts hidden, and stays shown once the player has shown it.
  for (const raw of [null, "nope", JSON.stringify(cols)]) assert.deepEqual(readHiddenColumns(raw, cols, ["cha"]), ["cha"]);
  assert.deepEqual(readHiddenColumns("[]", cols, ["cha"]), []);
});

test("messages with Undo show above the windows they come from (the Planner's removals)", () => {
  const css = (name) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), "utf8");
  const layer = (text, selector) => Number(new RegExp(`\\${selector} \\{[^}]*z-index: (\\d+)`).exec(text)?.[1]);
  const toasts = layer(css("app-pages.css"), ".toasts");
  const windows = layer(css("ui-kit.css"), ".modal-backdrop");
  assert.ok(windows > 0 && toasts > windows, `toasts ${toasts}, windows ${windows}`);
});

test("what looks ahead leaves out the fallen and those who left", () => {
  const units = [{ key: "alive", in_army: true }, { key: "fell", in_army: true, on_roster: true, death: { manual: true } }, { key: "left", in_army: false }];
  assert.deepEqual(rosterUnits(units).map((u) => u.key), ["alive", "fell"]);
  assert.deepEqual(livingUnits(units).map((u) => u.key), ["alive"]);
});

test("the Archive's This run names only who is in the army and alive", () => {
  const unit = (name, more) => ({ key: name, name, in_army: true, battalion: "Knights", skills: { authority: { rank: "B" } }, inventory: [{ name: "Iron Sword", kind: "weapon", uses: 9, full: 40 }], ...more });
  const units = [unit("Here"), unit("Fell", { death: { manual: true } }), unit("Left", { in_army: false })];
  assert.deepEqual(carriersByName(units).get("Iron Sword").map((c) => c.unit.name), ["Here"]);
  assert.deepEqual(leadersByBattalion(units).get("Knights").map((u) => u.name), ["Here"]);
  assert.deepEqual(canLead(units, "C").map((u) => u.name), ["Here"]);
});
