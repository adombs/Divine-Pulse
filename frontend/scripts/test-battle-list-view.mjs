import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BATTLE_LIST_VIEW, passesUnitAndRules, readBattleListView } from "../src/battleListView.ts";

const KINDS = ["mission", "auxiliary", "paralogue"];

test("nothing saved, or something unreadable: the defaults", () => {
  assert.deepEqual(readBattleListView(null, KINDS), DEFAULT_BATTLE_LIST_VIEW);
  assert.deepEqual(readBattleListView("{oops", KINDS), DEFAULT_BATTLE_LIST_VIEW);
  assert.deepEqual(readBattleListView("42", KINDS), DEFAULT_BATTLE_LIST_VIEW);
});

test("a saved sort and filters come back", () => {
  const saved = { sort: "turns", filters: { kinds: ["paralogue", "mission"], flawless: true, pulse: "no", part: "2" } };
  assert.deepEqual(readBattleListView(JSON.stringify(saved), KINDS), {
    sort: "turns",
    filters: { kinds: ["mission", "paralogue"], flawless: true, pulse: "no", part: "2", unit: null, rules: "any" },
  });
});

test("each part that no longer exists falls back on its own", () => {
  const saved = { sort: "shortest", filters: { kinds: ["mission", "gone"], flawless: "yes", pulse: "maybe", part: "1" } };
  assert.deepEqual(readBattleListView(JSON.stringify(saved), KINDS), {
    sort: "newest",
    filters: { kinds: ["mission"], flawless: false, pulse: "any", part: "1", unit: null, rules: "any" },
  });
});

test("the unit and rules filters are kept, and junk falls back", () => {
  const saved = { sort: "newest", filters: { unit: "lysithea", rules: "broke" } };
  const view = readBattleListView(JSON.stringify(saved), KINDS);
  assert.equal(view.filters.unit, "lysithea");
  assert.equal(view.filters.rules, "broke");
  const junk = readBattleListView(JSON.stringify({ filters: { unit: 7, rules: "maybe" } }), KINDS);
  assert.equal(junk.filters.unit, null);
  assert.equal(junk.filters.rules, "any");
});

test("battles a unit fought in, and battles that broke or kept the rules", () => {
  const roster = new Set(["lysithea", "leonie"]);
  const b1 = { id: "b1", units: [{ key: "lysithea" }, { key: "leonie" }] };
  const b2 = { id: "b2", units: [{ key: "leonie" }] };
  const broke = new Map([["b2", [{ rule: "Low man", why: "" }]]]);
  const any = { unit: null, rules: "any" };
  assert.equal(passesUnitAndRules({ ...any, unit: "lysithea" }, b1, roster, broke), true);
  assert.equal(passesUnitAndRules({ ...any, unit: "lysithea" }, b2, roster, broke), false);
  // A kept unit no longer on the roster doesn't narrow anything.
  assert.equal(passesUnitAndRules({ ...any, unit: "gone" }, b2, roster, broke), true);
  assert.equal(passesUnitAndRules({ ...any, rules: "broke" }, b2, roster, broke), true);
  assert.equal(passesUnitAndRules({ ...any, rules: "broke" }, b1, roster, broke), false);
  assert.equal(passesUnitAndRules({ ...any, rules: "kept" }, b1, roster, broke), true);
  // Rules not read yet: no narrowing.
  assert.equal(passesUnitAndRules({ ...any, rules: "kept" }, b2, roster, null), true);
});
