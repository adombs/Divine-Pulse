import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BATTLE_LIST_VIEW, readBattleListView } from "../src/battleListView.ts";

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
    filters: { kinds: ["mission", "paralogue"], flawless: true, pulse: "no", part: "2" },
  });
});

test("each part that no longer exists falls back on its own", () => {
  const saved = { sort: "shortest", filters: { kinds: ["mission", "gone"], flawless: "yes", pulse: "maybe", part: "1" } };
  assert.deepEqual(readBattleListView(JSON.stringify(saved), KINDS), {
    sort: "newest",
    filters: { kinds: ["mission"], flawless: false, pulse: "any", part: "1" },
  });
});
