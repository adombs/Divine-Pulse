import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { NO_FILTERS, passes, routesOf, withFields } = await vite.ssrLoadModule("/src/filters.ts");
const { ROUTE_IDS } = await vite.ssrLoadModule("/src/routeRules.ts");
const { MAX_MARKS, markLabel, parseMark, validMarks } = await vite.ssrLoadModule("/src/marks.ts");

const hilda = { key: "hilda", house: "Golden Deer", inRun: true, dead: false };
const edelgard = { key: "edelgard", house: "Black Eagles", inRun: true, dead: false };
const seteth = { key: "seteth", house: "Church of Seiros", inRun: false };
const dimitri = { key: "dimitri", house: "Blue Lions", inRun: false };
const people = [hilda, edelgard, seteth, dimitri];
const shown = (filters, opts) => people.filter((p) => passes({ ...NO_FILTERS, ...filters }, p, opts)).map((p) => p.key);

test("the Alive / Dead filter keeps the run's living or dead; people not in the run are neither", () => {
  const alive = { key: "hilda", house: "Golden Deer", inRun: true, dead: false };
  const dead = { key: "raphael", house: "Golden Deer", inRun: true, dead: true };
  const outside = { key: "dimitri", house: "Blue Lions", inRun: false };
  const only = (status) => [alive, dead, outside].filter((p) => passes({ ...NO_FILTERS, status }, p)).map((p) => p.key);
  assert.deepEqual(only([]), ["hilda", "raphael", "dimitri"]);
  assert.deepEqual(only(["alive"]), ["hilda"]);
  assert.deepEqual(only(["dead"]), ["raphael"]);
  assert.deepEqual(only(["alive", "dead"]), ["hilda", "raphael"]);
});

test("no filters shows everyone", () => {
  assert.deepEqual(shown({}), ["hilda", "edelgard", "seteth", "dimitri"]);
});

test("affiliations keep anyone in one of the chosen houses", () => {
  assert.deepEqual(shown({ affiliations: ["Golden Deer"] }), ["hilda"]);
  assert.deepEqual(shown({ affiliations: ["Blue Lions", "Church of Seiros"] }), ["seteth", "dimitri"]);
  assert.deepEqual(shown({ affiliations: ["Ashen Wolves"] }), []);
});

test("Current run only keeps the run's units, unless the page ignores it", () => {
  assert.deepEqual(shown({ runOnly: true }), ["hilda", "edelgard"]);
  assert.deepEqual(shown({ runOnly: true }, { ignoreRun: true }), ["hilda", "edelgard", "seteth", "dimitri"]);
});

test("routes keep anyone who can be fielded on one of the chosen routes", () => {
  assert.deepEqual(shown({ routes: ["cf"] }), ["edelgard"]);
  assert.deepEqual(shown({ routes: ["am"] }), ["hilda", "seteth", "dimitri"]);
  assert.deepEqual(shown({ routes: ["cf", "am"] }), ["hilda", "edelgard", "seteth", "dimitri"]);
});

test("filters combine: a person must pass every one that is set", () => {
  assert.deepEqual(shown({ routes: ["cf"], affiliations: ["Golden Deer", "Blue Lions"] }), []);
  assert.deepEqual(shown({ routes: ["am"], runOnly: true }), ["hilda"]);
  assert.deepEqual(shown({ routes: ["am"], affiliations: ["Golden Deer"] }), ["hilda"]);
  assert.deepEqual(shown({ affiliations: ["Blue Lions"], status: ["alive"] }), []);
});

test("route rules: house leaders, Hubert, Jeritza, Gilbert and Rhea stay on one route", () => {
  for (const [key, route] of [["edelgard", "cf"], ["hubert", "cf"], ["jeritza", "cf"], ["dimitri", "am"], ["gilbert", "am"], ["claude", "vw"], ["rhea", "ss"]]) {
    assert.deepEqual(routesOf(key), [route], key);
  }
});

test("route rules: the church four are on every route but Crimson Flower; everyone else on all four", () => {
  for (const key of ["seteth", "flayn", "catherine", "cyril"]) assert.deepEqual(routesOf(key), ["ss", "am", "vw"], key);
  for (const key of ["raphael", "byleth", "lysithea", "someone-new"]) assert.deepEqual(routesOf(key), ["cf", "ss", "am", "vw"], key);
  assert.deepEqual([...ROUTE_IDS], ["cf", "ss", "am", "vw"]);
});

test("route rules give everyone else a fresh list, so a caller can't change it for others", () => {
  assert.deepEqual(routesOf("hilda"), ["ss", "am", "vw"]);
  assert.deepEqual(routesOf("dedue"), ["am"]);
  routesOf("raphael").pop();
  assert.equal(routesOf("raphael").length, 4);
  assert.equal(ROUTE_IDS.length, 4);
});

test("a saved mark splits into its shape and colour; anything else is no mark", () => {
  assert.deepEqual(parseMark("star-gold"), { shape: "star", color: "gold" });
  assert.deepEqual(parseMark("circle-violet"), { shape: "circle", color: "violet" });
  for (const bad of [null, undefined, "", "star", "gold-star", "hexagon-red", "star-pink", "star-gold-big", "Star-Gold"]) {
    assert.equal(parseMark(bad), null, String(bad));
  }
});

test("a unit's saved marks: unknown ones dropped, no repeats, at most five, in order", () => {
  assert.deepEqual(validMarks(null), []);
  assert.deepEqual(validMarks(["star-gold", "hexagon-red", "star-gold", "circle-red"]), ["star-gold", "circle-red"]);
  const many = ["circle-red", "square-red", "triangle-red", "diamond-red", "star-red", "circle-blue"];
  assert.equal(MAX_MARKS, 5);
  assert.deepEqual(validMarks(many), many.slice(0, MAX_MARKS));
  assert.deepEqual(validMarks(["junk", ...many]), many.slice(0, MAX_MARKS), "an unknown mark doesn't use up a place");
});

test("a mark's name reads colour first", () => {
  assert.equal(markLabel("star", "gold"), "Gold star");
  assert.equal(markLabel("diamond", "violet"), "Violet diamond");
});

// The Supports page's route locks, endings and Linked Attack pairs (reference/supportRules.ts) run with these route
// filters, from their own file.
import "./test-support-rules.mjs";

test("Clear Filters and its Undo change only the page's own filters, from what they are now", () => {
  const roster = ["affiliation", "status"];
  const before = { affiliations: ["Golden Deer"], runOnly: false, routes: ["vw"], status: ["alive"] };
  const cleared = withFields(before, NO_FILTERS, roster);
  assert.deepEqual(cleared, { affiliations: [], runOnly: false, routes: ["vw"], status: [] });
  // Current run only is switched on in Characters, then Undo.
  assert.deepEqual(withFields({ ...cleared, runOnly: true }, before, roster), { ...before, runOnly: true });
});
