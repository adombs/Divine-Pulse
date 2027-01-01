import test from "node:test";
import assert from "node:assert/strict";
import { classFigure, classPicksKey, compareClasses, MAX_COMPARED, readClassPicks, togglePick } from "../src/classComparison.ts";

const stats = (extra = {}) => ({ hp: 0, str: 0, mag: 0, dex: 0, spd: 0, lck: 0, def: 0, res: 0, cha: 0, mv: 0, ...extra });
const cls = (name, extra = {}) => ({
  name, tier: "Intermediate", level: 10, seal: null, gender: null, restriction: "", requirements: [], requirement_any: false,
  bases: stats({ hp: 20 }), boosts: stats({ mv: 5 }), mount_boosts: {}, growths: stats(), skill_bonus: {}, proficient: [],
  abilities: [], mastery_ability: "", mastery_art: "", types: ["Infantry"], ...extra,
});
const rowOf = (sections, id) => sections.flatMap((s) => s.rows).find((r) => r.id === id);

test("all three views at once, growths without Mv, each with a total", () => {
  const sections = compareClasses([cls("Myrmidon"), cls("Soldier")]);
  assert.deepEqual(sections.map((s) => s.id), ["growths", "boosts", "bases"]);
  assert.equal(rowOf(sections, "growths-mv"), undefined);
  assert.ok(rowOf(sections, "boosts-mv"));
  assert.deepEqual(sections.map((s) => s.rows.at(-1).label), ["Total", "Total", "Total"]);
});

test("the highest figure in a row is best, ties too, and nothing when all agree", () => {
  const sections = compareClasses([
    cls("Swordmaster", { growths: stats({ spd: 20, str: 10 }) }),
    cls("Hero", { growths: stats({ spd: 10, str: 10 }) }),
    cls("Paladin", { growths: stats({ spd: 20, str: 10 }) }),
  ]);
  assert.deepEqual(rowOf(sections, "growths-spd").best, [true, false, true]);
  assert.deepEqual(rowOf(sections, "growths-str").best, [false, false, false]);
  assert.deepEqual(rowOf(sections, "growths-total").best, [true, false, true]);
  assert.equal(rowOf(sections, "growths-spd").cells[0].text, "+20%");
  assert.equal(rowOf(sections, "growths-lck").cells[0].text, "·");
});

test("the total leaves Mv out, and mounted extras show without changing the marks", () => {
  const sections = compareClasses([
    cls("Paladin", { boosts: stats({ mv: 7, def: 2 }), mount_boosts: { def: 2 } }),
    cls("Fortress Knight", { boosts: stats({ mv: 4, def: 3 }) }),
  ]);
  assert.deepEqual(rowOf(sections, "boosts-total").cells.map((c) => c.value), [2, 3]);
  assert.deepEqual(rowOf(sections, "boosts-mv").best, [true, false]);
  const def = rowOf(sections, "boosts-def");
  assert.equal(def.cells[0].text, "+2 (+2)");
  assert.equal(def.cells[0].title, "+2 more while mounted");
  assert.deepEqual(def.best, [false, true]);
});

test("figures read as changes or plain values", () => {
  assert.equal(classFigure(-10, "growths"), "-10%");
  assert.equal(classFigure(3, "boosts"), "+3");
  assert.equal(classFigure(0, "bases"), "0");
});

test("picks are kept per run, only classes that still exist, no repeats, at most four", () => {
  assert.notEqual(classPicksKey("a"), classPicksKey("b"));
  assert.equal(classPicksKey(null), classPicksKey(null));
  const known = ["Myrmidon", "Soldier", "Fighter", "Monk", "Lord"];
  assert.deepEqual(readClassPicks(JSON.stringify(["Lord", "Gone", "Lord", 4, "Monk"]), known), ["Lord", "Monk"]);
  assert.deepEqual(readClassPicks(JSON.stringify(known), known).length, MAX_COMPARED);
  assert.deepEqual(readClassPicks("not json", known), []);
  assert.deepEqual(readClassPicks(JSON.stringify({ a: 1 }), known), []);
  assert.deepEqual(togglePick(["a", "b", "c", "d"], "e"), ["a", "b", "c", "d"]);
  assert.deepEqual(togglePick(["a", "b"], "a"), ["b"]);
});

test("no change that is still the best of its row reads as 0, not a starred dot", () => {
  const row = rowOf(compareClasses([cls("Archer"), cls("Brigand", { growths: stats({ res: -5 }) })]), "growths-res");
  assert.deepEqual(row.best, [true, false]);
  assert.deepEqual(row.cells.map((c) => c.text), ["0", "-5%"]);
});

const { battalionPick, compareBattalions, compareWeapons, gearPicksKey, haveRankFor } = await import("../src/gearComparison.ts");
const bestOf = (sections, id) => rowOf(sections, id).best;

test("weapons: the highest figure is best, but the lowest weight; unknown figures aren't marked", () => {
  const sections = compareWeapons([
    { name: "Iron Sword", kind: "Weapon", might: 5, hit: 90, crit: 0, weight: 5, uses: 40 },
    { name: "Steel Sword", kind: "Weapon", might: 8, hit: 85, crit: 0, weight: 10, uses: 50 },
    { name: "Odd", kind: "Weapon", might: 8 },
  ]);
  assert.deepEqual(bestOf(sections, "might"), [false, true, true]);
  assert.deepEqual(bestOf(sections, "hit"), [true, false, false]);
  assert.deepEqual(bestOf(sections, "crit"), [false, false, false]);
  assert.deepEqual(bestOf(sections, "weight"), [true, false, false]);
  assert.equal(rowOf(sections, "weight").cells[0].value, 5);
  assert.equal(rowOf(sections, "uses").cells[2].value, null);
});

test("battalions: endurance, modifiers at levels 1 and 5, and the gambit's figures", () => {
  const levels = (n) => [1, 2, 3, 4, 5].map((l) => ({ phys_atk: n * l, avo: -n }));
  const full = (id, n) => ({ id, name: "Twins", description: "x", endurance: 20 + n, stats: { phys_atk: n }, stats_by_level: levels(n), gambit: { name: "G", description: "", might: n, hit: 50, uses: 2, area: { cells: Array(n).fill([0, 0]) } } });
  const sections = compareBattalions([full(1, 1), full(2, 3)]);
  assert.deepEqual(sections.map((s) => s.id), ["lv1", "lv5", "gambit"]);
  assert.deepEqual(bestOf(sections, "endurance"), [false, true]);
  assert.deepEqual(rowOf(sections, "lv5-phys_atk").cells.map((c) => c.text), ["+5", "+15"]);
  assert.deepEqual(rowOf(sections, "lv1-avo").cells.map((c) => c.text), ["−1", "−3"]);
  assert.deepEqual(bestOf(sections, "lv1-avo"), [true, false]);
  assert.deepEqual(bestOf(sections, "gambit-tiles"), [false, true]);
  // An older import: level 1 only, no gambit.
  const old = compareBattalions([{ name: "Old", description: "x", endurance: 30, stats: { hit: 5 } }, { name: "Older", description: "x", endurance: 30 }]);
  assert.deepEqual(old.map((s) => s.id), ["lv1", "gambit"]);
  assert.deepEqual(rowOf(old, "lv1-hit").cells.map((c) => c.value), [5, null]);
  // Two battalions can share a name, so they are picked by ID.
  assert.deepEqual([battalionPick({ id: 0, name: "Twins" }), battalionPick({ name: "Old" })], ["0", "Old"]);
  assert.equal(new Set([gearPicksKey("weapons", "a"), gearPicksKey("battalions", "a"), gearPicksKey("weapons", null)]).size, 3);
});

test("who has the rank for a weapon: living units, by name; unknown types say nothing", () => {
  const unit = (name, brawling, extra = {}) => ({ key: name, name, skills: { brawling: { rank: brawling, exp: 0 } }, ...extra });
  const units = [unit("Raphael", "B"), unit("Balthus", "C+"), unit("Caspar", "D+"), unit("Felix", "A", { death: { manual: true } }), { key: "x", name: "Unread" }];
  const who = (weapon) => haveRankFor(units, weapon)?.map((u) => u.name) ?? null;
  assert.deepEqual(who({ weapon_type: "Gauntlet", rank: "C" }), ["Balthus", "Raphael"]);
  assert.deepEqual(who({ weapon_type: "Sword", rank: "E" }), []);
  assert.equal(who({ weapon_type: "Magic", rank: "E" }), null);
  assert.equal(who({ weapon_type: "Sword" }), null);
});
