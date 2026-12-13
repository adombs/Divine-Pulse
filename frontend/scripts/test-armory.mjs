import test from "node:test";
import assert from "node:assert/strict";
import { armory, belowRank, entryTotal } from "../src/armory.ts";

const item = (name, kind, uses, full, weapon = null, extra = {}) => ({ id: 1, name, kind, uses, full, weapon, ...extra });
const rank = (r) => ({ rank: r, exp: 0 });
const unit = (key, inventory, skills = {}, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), inventory, skills, ...extra });
const ranks = { "Iron Sword": "E", "Killing Edge": "C", "Steel Lance": "D", "Training Bow": "E" };
const rankOf = (n) => ranks[n];

const units = [
  unit("felix", [item("Iron Sword", "weapon", 30, 40, "sword", { equipped: true }), item("Killing Edge", "weapon", 4, 20, "sword"), item("Vulnerary", "item", 3, null)], { sword: rank("B") }),
  unit("ashe", [item("Iron Sword", "weapon", 31, 40, "sword"), item("Killing Edge", "weapon", 20, 20, "sword"), item("Training Bow", "weapon", 50, 50, "bow"), item("Fire", "spell", 10, 10, "reason")], { sword: rank("D"), bow: rank("C") }),
  unit("dedue", [item("Steel Lance", "weapon", 2, 40, "lance"), item("Leather Shield", "equipment", 0, null)], { lance: rank("D+") }),
  unit("glenn", [item("Iron Sword", "weapon", 40, 40, "sword")], {}, { death: { battle_id: "b1" } }),
];

test("everything the living army carries, grouped by kind, with who carries it", () => {
  const sections = armory(units, rankOf, 5);
  assert.deepEqual(sections.map((s) => s.group), ["sword", "lance", "bow", "item", "equipment"]);
  const swords = sections[0].entries;
  assert.deepEqual(swords.map((e) => e.name), ["Iron Sword", "Killing Edge"]);
  // Glenn fell: his sword isn't counted. Fewest uses first.
  assert.deepEqual(swords[0].carriers.map((c) => c.unit.key), ["felix", "ashe"]);
  assert.equal(swords[0].carriers[0].equipped, true);
  assert.equal(entryTotal(swords[0]), "×2 · 61 of 80 uses");
  assert.equal(swords[1].rank, "C");
  // Spells are learned, not carried.
  assert.ok(!sections.some((s) => s.entries.some((e) => e.name === "Fire")));
  const items = sections.find((s) => s.group === "item").entries;
  assert.equal(entryTotal(items[0]), "3 uses");
  const equipment = sections.find((s) => s.group === "equipment").entries;
  assert.equal(entryTotal(equipment[0]), "");
});

test("low uses and ranks too low to wield", () => {
  const killing = armory(units, rankOf, 5)[0].entries[1];
  const [felix, ashe] = killing.carriers;
  assert.equal(felix.low, true);
  assert.equal(felix.belowRank, false);
  assert.equal(ashe.belowRank, true); // D below C
  assert.equal(ashe.low, false); // full

  const low = armory(units, rankOf, 5, "low");
  assert.deepEqual(low.flatMap((s) => s.entries.map((e) => `${e.name}:${e.carriers.map((c) => c.unit.key)}`)), ["Killing Edge:felix", "Steel Lance:dedue"]);
  const below = armory(units, rankOf, 5, "below-rank");
  assert.deepEqual(below.flatMap((s) => s.entries.map((e) => `${e.name}:${e.carriers.map((c) => c.unit.key)}`)), ["Killing Edge:ashe"]);
});

test("unknown ranks are never too low", () => {
  assert.equal(belowRank(unit("x", [], {}), "sword", "C"), false);
  assert.equal(belowRank(unit("x", [], { sword: rank("E") }), "sword", undefined), false);
  assert.equal(belowRank(unit("x", [], { brawling: rank("E+") }), "gauntlets", "D"), true);
  assert.equal(belowRank(unit("x", [], { sword: rank("E") }), "sword", "E"), false);
});
