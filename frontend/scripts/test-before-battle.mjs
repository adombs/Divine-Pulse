import test from "node:test";
import assert from "node:assert/strict";
import { armyHealingLine, beforeBattleChecks, DEFAULT_LIMITS, readLimits, withoutArmyHealing } from "../src/beforeBattle.ts";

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
  assert.deepEqual(readLimits({ usesAtMost: 3.4, endurancePercent: 250 }), { usesAtMost: 3, endurancePercent: 100, ranks: true, armyHealing: true, since: true });
  assert.deepEqual(readLimits({ usesAtMost: -2, endurancePercent: "x", ranks: false, armyHealing: "no", since: false }), { usesAtMost: 0, endurancePercent: DEFAULT_LIMITS.endurancePercent, ranks: false, armyHealing: true, since: false });
});

const weapon = (name, weaponType, uses = 40) => ({ id: 2, name, kind: "weapon", uses, full: 40, weapon: weaponType });
const rankOf = (name) => ({ "Steel Sword": "D", "Iron Sword": "E", "Silver Axe": "C", "Iron Gauntlets": "D" })[name];

test("a weapon the unit's skill rank is still below, only when the rank it needs is known", () => {
  const u = unit("raphael", {
    inventory: [vulnerary, weapon("Steel Sword", "sword"), weapon("Iron Sword", "sword"), weapon("Silver Axe", "axe"), weapon("Iron Gauntlets", "gauntlets"), weapon("Training Bow", "bow")],
    skills: { sword: { rank: "E+", exp: 0 }, axe: { rank: "C", exp: 0 }, brawling: { rank: "E", exp: 0 } },
  });
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup({ rankOf })), "raphael"), [
    "rank: Steel Sword needs rank D in Sword; Raphael has E+",
    "rank: Iron Gauntlets needs rank D in Brawling; Raphael has E",
  ]);
  // Without the reference's ranks, or with the check off, nothing is said.
  assert.deepEqual(beforeBattleChecks([u], lookup()), []);
  assert.deepEqual(beforeBattleChecks([u], lookup({ rankOf }), { ...DEFAULT_LIMITS, ranks: false }), []);
});

test("the army line when nobody can heal", () => {
  const sword = { inventory: [weapon("Iron Sword", "sword")] };
  const line = armyHealingLine([unit("a", sword), unit("b", sword)]);
  assert.equal(line?.kind, "healing");
  assert.match(line.text, /^The army has no healing/);
  // A healing item with uses left, or a healing spell, is enough.
  assert.equal(armyHealingLine([unit("a", sword), unit("b")]), null);
  assert.equal(armyHealingLine([unit("a", sword), unit("b", { inventory: [item("Heal", 3, 3, "spell")] })]), null);
  assert.notEqual(armyHealingLine([unit("a", sword), unit("b", { inventory: [item("Vulnerary", 0, 3, "item"), item("Fire", 5, 5, "spell")] })]), null);
  // The fallen don't count, nothing read says nothing, and the check can be off.
  assert.notEqual(armyHealingLine([unit("a", sword), unit("b", { death: { battle_id: "b1" } })]), null);
  assert.equal(armyHealingLine([unit("a", { inventory: undefined })]), null);
  assert.equal(armyHealingLine([unit("a", sword)], { ...DEFAULT_LIMITS, armyHealing: false }), null);
});

test("the army line stands in for each unit's missing healing item", () => {
  const sword = { inventory: [weapon("Iron Sword", "sword")] };
  const worn = { inventory: [weapon("Iron Sword", "sword", 2)] };
  const checks = beforeBattleChecks([unit("a", sword), unit("b", worn)], lookup());
  assert.deepEqual(checks.map((c) => c.lines.map((l) => l.kind)), [["healing"], ["uses", "healing"]]);
  // a had only the healing line, so a goes; b keeps what is still its own.
  assert.deepEqual(withoutArmyHealing(checks).map((c) => [c.unit.key, c.lines.map((l) => l.kind)]), [["b", ["uses"]]]);
});

test("Since the last battle is a line of its own, only while switched on", () => {
  const u = unit("a", { inventory: [item("Vulnerary", 3, 3, "item")] });
  const sinceOf = () => "Since the last battle: Sword C → C+";
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup({ sinceOf })), "a"), ["since: Since the last battle: Sword C → C+"]);
  assert.deepEqual(beforeBattleChecks([u], lookup({ sinceOf }), { ...DEFAULT_LIMITS, since: false }), []);
});
