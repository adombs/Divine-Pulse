import test from "node:test";
import assert from "node:assert/strict";
import { armory, belowRank, carrierCount, entryTotal, GROUP_LABEL } from "../src/armory.ts";
import { carriersByName, carriersText, carrierUses, leadersByBattalion } from "../src/archiveRun.ts";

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
  assert.equal(entryTotal(swords[0]), "61 / 80");
  assert.equal(swords[1].rank, "C");
  // Spells are learned, not carried.
  assert.ok(!sections.some((s) => s.entries.some((e) => e.name === "Fire")));
  const items = sections.find((s) => s.group === "item").entries;
  assert.equal(entryTotal(items[0]), "3");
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
  assert.equal(carrierCount(low), 2);
  const below = armory(units, rankOf, 5, "below-rank");
  assert.deepEqual(below.flatMap((s) => s.entries.map((e) => `${e.name}:${e.carriers.map((c) => c.unit.key)}`)), ["Killing Edge:ashe"]);
});

test("an item is low on its last use, once its full uses are known (the game keeps none with it)", () => {
  const bag = [unit("a", [item("Vulnerary", "item", 1, null)]), unit("b", [item("Vulnerary", "item", 2, null)])];
  assert.deepEqual(armory(bag, rankOf, 5, "low"), []);
  const low = armory(bag, rankOf, 5, "low", () => 3);
  assert.deepEqual(low[0].entries[0].carriers.map((c) => [c.unit.key, c.uses, c.full]), [["a", 1, 3]]);
  assert.equal(entryTotal(armory(bag, rankOf, 5, "all", () => 3)[0].entries[0]), "3 / 6");
});

test("an Awakening army's weapons, staves and items, with no uses counted for what never runs out", () => {
  const bag = (key, inventory) => unit(key, inventory, {}, { game: "fea" });
  const army = [
    bag("chrom", [item("Falchion", "weapon", 0, null, "sword", { equipped: true }), item("Rapier", "weapon", 3, 35, "sword"), item("Vulnerary", "item", 1, 3)]),
    bag("robin", [item("Thunder", "weapon", 45, 45, "tome"), item("Item 201", "other", 9, 9)]),
    bag("lissa", [item("Heal", "weapon", 30, 30, "staff"), item("Vulnerary", "item", 3, 3)]),
    bag("nowi", [item("Dragonstone", "weapon", 50, 50, "stone")]),
  ];
  const sections = armory(army, () => undefined, 5);
  assert.deepEqual(sections.map((s) => GROUP_LABEL[s.group]), ["Swords", "Tomes", "Staves", "Stones", "Items", "Other"]);
  const [falchion, rapier] = sections[0].entries;
  assert.equal(falchion.carriers[0].endless, true);
  assert.equal(entryTotal(falchion), "");
  assert.equal(entryTotal(rapier), "3 / 35");
  assert.deepEqual(armory(army, () => undefined, 5, "low").flatMap((s) => s.entries.map((e) => e.name)), ["Rapier", "Vulnerary"]);
  // Three Houses still leaves out what its data can't name, and counts a broken weapon's 0 uses.
  assert.deepEqual(armory([unit("a", [item("Item 999", "other", 1, null)])], rankOf, 5), []);
  assert.equal(entryTotal(armory([unit("a", [item("Iron Sword", "weapon", 0, 40, "sword")])], rankOf, 5)[0].entries[0]), "0 / 40");
});

test("unknown ranks are never too low", () => {
  assert.equal(belowRank(unit("x", [], {}), "sword", "C"), false);
  assert.equal(belowRank(unit("x", [], { sword: rank("E") }), "sword", undefined), false);
  assert.equal(belowRank(unit("x", [], { brawling: rank("E+") }), "gauntlets", "D"), true);
  assert.equal(belowRank(unit("x", [], { sword: rank("E") }), "sword", "E"), false);
});

test("the Archive's This run: who carries each weapon or item, and who leads each battalion", () => {
  const run = [
    unit("raphael", [item("Steel Axe", "weapon", 32, 50, "axe"), item("Vulnerary", "item", 3, null), item("Fire", "spell", 5, 5, "reason")], {}, { battalion: "Leicester Mercenaries" }),
    unit("leonie", [item("Steel Axe", "weapon", 50, 50, "axe"), item("Leather Shield", "equipment", 0, null)], {}, { battalion: "Leicester Mercenaries" }),
    unit("hilda", [item("Steel Axe", "weapon", 10, 50, "axe")], {}, { battalion: "Goneril Valkyries", death: { battle_id: "b1" } }),
    unit("ignatz", undefined),
  ];
  const carried = carriersByName(run);
  assert.deepEqual(carried.get("Steel Axe").map((c) => c.unit.key), ["leonie", "raphael"]); // by name; the fallen left out
  assert.equal(carried.has("Fire"), false); // spells are learned, not carried
  assert.equal(carriersText(carried.get("Steel Axe")), "Leonie (50 of 50 uses), Raphael (32 of 50 uses)");
  assert.equal(carrierUses(carried.get("Vulnerary")[0]), "3 uses");
  assert.equal(carrierUses(carried.get("Leather Shield")[0]), "");
  const leaders = leadersByBattalion(run);
  assert.deepEqual(leaders.get("Leicester Mercenaries").map((u) => u.key), ["leonie", "raphael"]);
  assert.equal(leaders.has("Goneril Valkyries"), false);
});
