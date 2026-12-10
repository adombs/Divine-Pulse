import test from "node:test";
import assert from "node:assert/strict";
import { expectedGains, growthLookup, growthLuck, levelUpChances, luckByUnit, luckKind, luckLabel, points } from "../src/growthLuck.ts";

const stats = (o = {}) => ({ hp: 0, str: 0, mag: 0, dex: 0, spd: 0, lck: 0, def: 0, res: 0, cha: 0, ...o });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} should be ${b}`);

// Made-up numbers: one character, two classes (one of them a story class).
const REF = {
  characters: [{ name: "Tester", full_name: "Tester Testington", growths: stats({ hp: 50, str: 50 }), maxes: stats({ hp: 60, str: 30, mag: 30 }) }],
  classes: [
    { name: "Fighter", growths: stats({ str: 30 }), boosts: stats({ hp: 2 }) },
    { name: "Great Lord", growths: stats({ str: 50, hp: 50 }), boosts: stats() },
  ],
};
const lookup = growthLookup(REF, true);
const unit = (o = {}) => ({ key: "a", name: "Tester", class_name: "Fighter", level_ups: 1, start: {}, gains: {}, ...o });

test("a stat's chance is the character's growth plus the class's, and a growth over 100 is certain", () => {
  const c = levelUpChances(stats({ hp: 150, str: 30 }), stats({ str: 10 }));
  near(c.hp, 1 / (1 - 0)); // certain to rise, so the level-up is never empty
  assert.ok(c.str > 0 && c.str < 1);
});

test("empty level-ups are rolled again: chances scale up by 1 / (chance anything rises)", () => {
  // Two stats at 50% each: 75% of rolls give something, so each stat's chance is 0.5 / 0.75.
  const c = levelUpChances(stats({ hp: 50, str: 50 }), stats());
  near(c.hp, 2 / 3);
  near(c.str, 2 / 3);
  near(c.mag, 0);
});

test("a stat at its cap can't rise, and the others share the level-up", () => {
  const c = levelUpChances(stats({ hp: 50, str: 50 }), stats(), { hp: 0 });
  near(c.hp, 0);
  near(c.str, 1);
});

test("a character with no growths at all expects nothing, not NaN", () => {
  const e = expectedGains(5, stats(), stats());
  assert.deepEqual(Object.values(e), Array(9).fill(0));
});

test("expected points are the chance times the level-ups, never above the room under the cap", () => {
  near(expectedGains(3, stats({ hp: 50, str: 50 }), stats()).hp, 2);
  near(expectedGains(3, stats({ hp: 50, str: 50 }), stats(), { hp: 1 }).hp, 1);
});

test("luck adds the character's and the class's growth per level-up and compares with the gains", () => {
  // Str: 80% (50 + 30); HP: 50%. Rolled again when empty: 1 - 0.2 * 0.5 = 0.9.
  const luck = growthLuck([unit({ level_ups: 10, gains: { str: 9, hp: 3 } })], lookup);
  near(luck.expected, 10 * (0.8 + 0.5) / 0.9);
  assert.equal(luck.actual, 12);
  assert.equal(luck.counted, 10);
  assert.equal(luck.skipped, 0);
  assert.deepEqual(luck.stats.map((s) => s.key), ["hp", "str"]);
  near(luck.difference, 12 - 10 * 1.3 / 0.9);
});

test("battles add up, and each battle uses the class the unit was in", () => {
  const luck = growthLuck([unit({ level_ups: 1, gains: { str: 1 } }), unit({ class_name: "Great Lord", level_ups: 1, gains: { hp: 1 } })], lookup);
  assert.equal(luck.counted, 2);
  assert.equal(luck.actual, 2);
});

test("a stat already at its cap at the start of the battle is not expected to rise", () => {
  // The on-screen Str 30 is the cap; the class gives no Str bonus.
  const capped = growthLuck([unit({ start: { str: 30 }, level_ups: 4, gains: { hp: 4 } })], lookup);
  near(capped.expected, 4); // Only HP can rise, so every level-up gives one.
  // HP on screen 62 with +2 from the class is 60 of 60: also at the cap.
  const both = growthLuck([unit({ start: { str: 30, hp: 62 }, level_ups: 4 })], lookup);
  near(both.expected, 0);
});

test("level-ups the Archive can't price are left out and reported, and units with none give null", () => {
  const luck = growthLuck([unit({ level_ups: 2, gains: { str: 1 } }), unit({ name: "Stranger", level_ups: 3, gains: { str: 3 } })], lookup);
  assert.equal(luck.counted, 2);
  assert.equal(luck.skipped, 3);
  assert.equal(luck.actual, 1);
  assert.equal(growthLuck([unit({ level_ups: 0 })], lookup), null);
  assert.equal(growthLuck([unit({ name: "Stranger" })], lookup), null);
});

test("a battle without recorded start values is still counted, with no cap applied", () => {
  assert.equal(growthLuck([unit({ start: {} })], lookup).counted, 1);
});

test("a story class stays out of the numbers while the spoiler setting hides it", () => {
  const hidden = growthLookup(REF, false);
  assert.equal(hidden.classNamed("Great Lord"), null);
  assert.ok(hidden.classNamed("Fighter"));
  const luck = growthLuck([unit({ class_name: "Great Lord", level_ups: 2, gains: { hp: 2 } }), unit({ level_ups: 1, gains: { str: 1 } })], hidden);
  assert.equal(luck.counted, 1);
  assert.equal(luck.skipped, 2);
  assert.equal(luck.actual, 1);
  assert.ok(lookup.classNamed("Great Lord"));
});

test("a class spelled a little differently still matches, and a character is found by full name too", () => {
  assert.ok(lookup.classNamed("Fightr"));
  assert.ok(lookup.character("Tester Testington"));
  assert.equal(lookup.character("Nobody"), null);
});

test("every unit of a run gets its own luck, by key", () => {
  const out = luckByUnit([{ units: [unit({ key: "a", gains: { str: 1 } }), unit({ key: "b", level_ups: 0 })] }, { units: [unit({ key: "a", gains: { hp: 1 } })] }], lookup);
  assert.deepEqual([...out.keys()], ["a"]);
  assert.equal(out.get("a").counted, 2);
  assert.equal(out.get("a").actual, 2);
});

test("the one-line summary and the kinds", () => {
  assert.equal(luckLabel(4.4), "+4 over expected");
  assert.equal(luckLabel(-2.6), "3 below expected");
  assert.equal(luckLabel(0.3), "on expected");
  assert.equal(luckLabel(-0.4), "on expected");
  assert.equal(luckKind(1), "lucky");
  assert.equal(luckKind(-1), "unlucky");
  assert.equal(luckKind(0.9), "even");
  assert.equal(points(3.04), "3");
  assert.equal(points(3.46), "3.5");
});
