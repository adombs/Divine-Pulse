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
  const u = unit("a", { inventory: [item("Iron Sword", 4, 40), item("Steel Sword", 30, 40), item("Fire", 1, 5, "spell"), item("Training Axe", 0, 50), vulnerary, item("Concoction", 1, 3, "item")] });
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup()), "a"), ["uses: Iron Sword: 4 of 40 uses left", "uses: Training Axe is used up", "uses: Concoction: 1 of 3 uses left"]);
  // The player's limit.
  assert.deepEqual(linesOf(beforeBattleChecks([u], lookup(), { ...DEFAULT_LIMITS, usesAtMost: 1 }), "a"), ["uses: Training Axe is used up", "uses: Concoction: 1 of 3 uses left"]);
  // The game keeps no full count with an item: the reference's says when it is on its last use.
  const last = unit("b", { inventory: [item("Vulnerary", 1, null, "item")] });
  assert.deepEqual(beforeBattleChecks([last], lookup()), []);
  assert.deepEqual(linesOf(beforeBattleChecks([last], lookup({ fullOf: () => 3 })), "b"), ["uses: Vulnerary: 1 of 3 uses left"]);
});

test("no healing item, only when the inventory was read", () => {
  assert.deepEqual(linesOf(beforeBattleChecks([unit("a", { inventory: [item("Iron Sword", 40, 40)] })], lookup()), "a"), ["healing: No healing item"]);
  assert.deepEqual(linesOf(beforeBattleChecks([unit("a", { inventory: [item("Vulnerary", 0, 3, "item")] })], lookup()), "a"), ["uses: Vulnerary is used up", "healing: No healing item"]);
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

test("a planned class: said once the exam can be taken, and only then", () => {
  const ready = unit("a", { plan: plan(["Mercenary"]), skills: { sword: { rank: "C", exp: 0 } } });
  const young = unit("b", { plan: plan(["Mercenary"]), skills: { sword: { rank: "C+", exp: 0 } } });
  const ranks = unit("c", { plan: plan(["Fighter"]), skills: { axe: { rank: "E", exp: 0 } } });
  const levels = { a: 12, b: 8, c: 6 };
  const checks = beforeBattleChecks([ready, young, ranks], lookup({ levelOf: (u) => levels[u.key] }));
  assert.deepEqual(linesOf(checks, "a"), ["exam: Can take the Mercenary exam"]);
  // Level or ranks short: nothing to do before this battle (the Team plan says what is missing).
  assert.deepEqual(checks.map((c) => c.unit.key), ["a"]);
  // Without a recorded level (or while the battles are being read) nothing is claimed.
  assert.deepEqual(beforeBattleChecks([ready], lookup()), []);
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
    "rank: Steel Sword needs Sword D (now E+)",
    "rank: Iron Gauntlets needs Brawling D (now E)",
  ]);
  // Without the reference's ranks, or with the check off, nothing is said.
  assert.deepEqual(beforeBattleChecks([u], lookup()), []);
  assert.deepEqual(beforeBattleChecks([u], lookup({ rankOf }), { ...DEFAULT_LIMITS, ranks: false }), []);
});

test("the army line when nobody can heal", () => {
  const sword = { inventory: [weapon("Iron Sword", "sword")] };
  const line = armyHealingLine([unit("a", sword), unit("b", sword)]);
  assert.equal(line?.kind, "healing");
  assert.match(line.text, /^Nobody carries a healing item/);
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

test("healing switched off says nothing about it: not once for the army, and not under every unit instead", () => {
  const off = { ...DEFAULT_LIMITS, armyHealing: false };
  const units = [unit("a", { inventory: [] }), unit("b", { inventory: [] })];
  const kinds = (limits) => beforeBattleChecks(units, lookup(), limits).flatMap((c) => c.lines.map((l) => l.kind));
  assert.deepEqual(kinds(DEFAULT_LIMITS), ["healing", "healing"]);
  assert.deepEqual(kinds(off), []);
  assert.equal(armyHealingLine(units, off), null);
});
