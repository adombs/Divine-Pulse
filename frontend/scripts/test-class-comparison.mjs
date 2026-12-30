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
