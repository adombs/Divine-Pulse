import test from "node:test";
import assert from "node:assert/strict";
import { gambitEntryFor, gambitsFrom, gambitsOf } from "../src/reference/gambits.ts";

// The Archive's Gambits tab: each gambit once, with every battalion that carries it.
const stride = { id: 1, name: "Stride", description: "Allies move further.", uses: 1, range: [1, 1], area: { cells: [[0, -1]] } };
const battalion = (name, gambit, extra = {}) => ({ name, description: "", endurance: 30, ...(gambit ? { gambit } : {}), ...extra });

test("a gambit several battalions share is one entry, listing each of them", () => {
  const list = [battalion("Alpha", stride), battalion("Beta", { ...stride, id: 7 }), battalion("Gamma", { name: "Assembly", description: "Hits a crowd.", might: 8 })];
  const entries = gambitsFrom(list);
  assert.deepEqual(entries.map((e) => [e.key, e.battalions.map((b) => b.name), e.versions]), [
    ["Stride", ["Alpha", "Beta"], 1],
    ["Assembly", ["Gamma"], 1],
  ]);
});

test("copies of a name whose numbers or area differ stay apart, each with its own key", () => {
  const list = [battalion("Alpha", stride), battalion("Beta", { ...stride, uses: 2 }), battalion("Delta", stride), battalion("Omega", { ...stride, area: { cells: [[0, -1], [0, -2]] } })];
  const entries = gambitsFrom(list);
  assert.deepEqual(entries.map((e) => [e.key, e.battalions.map((b) => b.name), e.versions]), [
    ["Stride", ["Alpha", "Delta"], 3],
    ["Stride (Beta)", ["Beta"], 3],
    ["Stride (Omega)", ["Omega"], 3],
  ]);
});

test("battalions with no gambit, and an import with no battalions, add nothing", () => {
  assert.deepEqual(gambitsFrom([battalion("Plain"), battalion("Nameless", { name: "", description: "" })]), []);
  assert.deepEqual(gambitsFrom([]), []);
});

test("a gambit name opens the version the unit's battalion carries, else the first", () => {
  const entries = gambitsFrom([battalion("Alpha", stride), battalion("Beta", { ...stride, uses: 2 })]);
  assert.equal(gambitEntryFor(entries, "Stride").key, "Stride");
  assert.equal(gambitEntryFor(entries, "stride", "Beta").key, "Stride (Beta)");
  assert.equal(gambitEntryFor(entries, "Stride", "Somebody else's").key, "Stride");
  assert.equal(gambitEntryFor(entries, "Nothing like it"), null);
  assert.equal(gambitEntryFor([], "Stride"), null);
});

test("the list is worked out once per import", () => {
  const list = [battalion("Alpha", stride)];
  assert.equal(gambitsOf(list), gambitsOf(list));
});

test("the game's unused battalions are left out", () => {
  const list = [battalion("Spare", stride, { description: "-", endurance: 0 }), battalion("Character exclusive spare 6", stride, { description: "Character exclusive spare 6" }), battalion("Alpha", stride)];
  assert.deepEqual(gambitsFrom(list).map((e) => e.battalions.map((b) => b.name)), [["Alpha"]]);
});
