import test from "node:test";
import assert from "node:assert/strict";
import { beforeBattleChecks, DEFAULT_LIMITS, readLimits } from "../src/beforeBattle.ts";

const item = (name, uses, full, kind = "weapon") => ({ id: 1, name, kind, uses, full });
const vulnerary = item("Vulnerary", 3, 3, "item");
const unit = (key, extra = {}) => ({
  key, name: key[0].toUpperCase() + key.slice(1), class_name: "Noble", gender: "Female", abilities: [], personal_ability: "", skills: {},
  inventory: [vulnerary], ...extra,
});
const plan = (classes) => ({ classes, skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "" });
const gameClass = (name, requirements, level = 10, extra = {}) => ({ name, gender: null, level, seal: "Intermediate Seal", requirements, requirement_any: false, ...extra });
const lookup = (extra = {}) => ({
  character: () => undefined, characterKey: (u) => u.key, classes: [gameClass("Mercenary", [{ skill: "sword", rank: "C" }]), gameClass("Fighter", [{ skill: "axe", rank: "D" }, { skill: "bow", rank: "D" }], 5, { requirement_any: true })],
  tidy: (s) => s, battalionEndurance: () => 20, levelOf: () => undefined, ...extra,
});
const linesOf = (checks, key) => checks.find((c) => c.unit.key === key)?.lines.map((l) => `${l.kind}: ${l.text}`) ?? [];

test("weapons and items about to run out; spells and full ones aren't", () => {
  const u = unit("a", { inventory: [item("Iron Sword", 4, 40), item("Steel Sword", 30, 40), item("Fire", 1, 5, "spell"), item("Training Axe", 0, 50), vulnerary, item("Concoction", 2, 3, "item")] });
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup()), "a"), ["uses: Iron Sword: 4 of 40 uses left", "uses: Training Axe is used up", "uses: Concoction: 2 of 3 uses left"]);
  // The player's limit.
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup(), { ...DEFAULT_LIMITS, usesAtMost: 1 }), "a"), ["uses: Training Axe is used up"]);
});

test("no healing item, only when the inventory was read", () => {
  assert.deepEqual(linesOf(beforeBattleChecks([unit("a", { inventory: [item("Iron Sword", 40, 40)] })], lookup()), "a"), ["healing: No healing item (Vulnerary, Concoction or Elixir)"]);
  assert.deepEqual(linesOf(beforeBattleChecks([unit("a", { inventory: [item("Vulnerary", 0, 3, "item")] })], lookup()), "a"), ["uses: Vulnerary is used up", "healing: No healing item (Vulnerary, Concoction or Elixir)"]);
  assert.deepEqual(beforeBattleChecks([unit("a", { inventory: undefined })], lookup()), []);
});

test("a battalion low on endurance, against its full endurance", () => {
  const low = unit("a", { battalion: "Leicester Mercenaries", battalion_endurance: 5 });
  const spent = unit("b", { battalion: "Leicester Mercenaries", battalion_endurance: 0 });
  const fine = unit("c", { battalion: "Leicester Mercenaries", battalion_endurance: 15 });
  const unknown = unit("d", { battalion: "Leicester Mercenaries", battalion_endurance: null });
  const checks = beforeBattleChecks([low, spent, fine, unknown], lookup());
  assert.deepEqual(linesOf(checks, "a"), ["battalion: Leicester Mercenaries: 5 of 20 endurance"]);
  assert.deepEqual(linesOf(checks, "b"), ["battalion: Leicester Mercenaries has no endurance left"]);
  assert.deepEqual(checks.map((c) => c.unit.key), ["a", "b"]);
  assert.deepEqual(beforeBattleChecks([low], lookup({ battalionEndurance: () => undefined })), []);
});

test("a planned class: exam ready, ranks ready but level short, or level reached with ranks missing", () => {
  const ready = unit("a", { plan: plan(["Mercenary"]), skills: { sword: { rank: "C", exp: 0 } } });
  const young = unit("b", { plan: plan(["Mercenary"]), skills: { sword: { rank: "C+", exp: 0 } } });
  const ranks = unit("c", { plan: plan(["Fighter"]), skills: { axe: { rank: "E", exp: 0 } } });
  const levels = { a: 12, b: 8, c: 6 };
  const checks = beforeBattleChecks([ready, young, ranks], lookup({ levelOf: (u) => levels[u.key] }));
  assert.deepEqual(linesOf(checks, "a"), ["exam: Can take the Mercenary exam"]);
  assert.deepEqual(linesOf(checks, "b"), ["exam-level: Skill ranks ready for Mercenary; level 8 of 10"]);
  assert.deepEqual(linesOf(checks, "c"), ["level: Level for Fighter reached; still needs Axe D or Bow D"]);
  // Without a recorded level, ranks are enough to say so.
  assert.deepEqual(linesOf(beforeBattleChecks([young], lookup()), "b"), ["exam: Can take the Mercenary exam"]);
  // A class already mastered isn't waiting.
  assert.deepEqual(beforeBattleChecks([unit("d", { plan: plan(["Mercenary"]), mastered_classes: ["Mercenary"], skills: { sword: { rank: "C", exp: 0 } } })], lookup()), []);
});

test("the fallen and units out of the army are left out", () => {
  const empty = { inventory: [item("Iron Sword", 1, 40)] };
  const checks = beforeBattleChecks([unit("a", { ...empty, death: { battle_id: "b1" } }), unit("b", { ...empty, in_army: false }), unit("c", empty)], lookup());
  assert.deepEqual(checks.map((c) => c.unit.key), ["c"]);
});

test("saved limits are kept within sense", () => {
  assert.deepEqual(readLimits(null), DEFAULT_LIMITS);
  assert.deepEqual(readLimits({ usesAtMost: 3.4, endurancePercent: 250 }), { usesAtMost: 3, endurancePercent: 100 });
  assert.deepEqual(readLimits({ usesAtMost: -2, endurancePercent: "x" }), { usesAtMost: 0, endurancePercent: DEFAULT_LIMITS.endurancePercent });
});
