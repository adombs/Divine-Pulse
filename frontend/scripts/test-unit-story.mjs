import assert from "node:assert/strict";
import test from "node:test";
import { gainsText, sparkPoints, unitStory } from "../src/unitStory.ts";

const battle = (id, startedAt, more = {}) => ({
  id, title: `Battle ${id}`, startedAt, live: false, className: "Noble", startLevel: 1, level: 1, levelUps: 0, gains: {},
  defeats: 0, dealt: 0, taken: 0, mvp: false, lost: false, adjutant: false, now: { hp: 20, str: 5, mag: 4, dex: 5, spd: 6, def: 4, res: 3 }, ...more,
});

test("battles come oldest first, with class changes and gains in words", () => {
  const story = unitStory([
    battle("b", "2026-12-02", { className: "Myrmidon", level: 6, levelUps: 1, gains: { spd: 2, str: 1, mv: 0 }, defeats: 3, mvp: true }),
    battle("a", "2026-12-01", { level: 5, defeats: 1, dealt: 30, taken: 10 }),
    battle("c", "2026-12-03", { className: "Myrmidon", level: 6, lost: true, defeats: null, dealt: null }),
  ]);
  assert.deepEqual(story.rows.map((r) => r.id), ["a", "b", "c"]);
  assert.deepEqual(story.rows.map((r) => r.classBefore), [null, "Noble", null]);
  assert.equal(story.rows[1].gainsText, "Str +1, Spd +2");
  assert.deepEqual(story.totals, { battles: 3, defeats: 4, dealt: 30, taken: 10, mvps: 1, levelUps: 1, lost: 1, classes: ["Noble", "Myrmidon"] });
  assert.deepEqual(story.series.find((s) => s.key === "level").values, [1, 5, 6, 6]);
});

test("the charts begin before the first battle, so they show everything the totals count", () => {
  const story = unitStory([
    battle("a", "1", { level: 2, levelUps: 1, gains: { spd: 1 }, now: { hp: 20, str: 5, mag: 4, dex: 5, spd: 6, def: 4, res: 3 } }),
    battle("b", "2", { startLevel: 2, level: 3, levelUps: 1, gains: { spd: 1 }, now: { hp: 20, str: 5, mag: 4, dex: 5, spd: 7, def: 4, res: 3 } }),
  ]);
  const values = (key) => story.series.find((s) => s.key === key).values;
  assert.deepEqual(values("level"), [1, 2, 3]);
  assert.equal(values("level").at(-1) - values("level")[0], story.totals.levelUps);
  assert.deepEqual(values("spd"), [5, 6, 7]);
  assert.deepEqual(values("hp"), [20, 20, 20]);
});

test("a unit who reclassed back keeps both changes, and an unread class keeps the last one", () => {
  const story = unitStory([
    battle("a", "1", { className: "Noble" }), battle("b", "2", { className: "" }), battle("c", "3", { className: "Fighter" }), battle("d", "4", { className: "Noble" }),
  ]);
  assert.deepEqual(story.rows.map((r) => r.classBefore), [null, null, "Noble", "Fighter"]);
  assert.deepEqual(story.totals.classes, ["Noble", "Fighter"]);
});

test("no battles: empty totals and no charts; a stat missing from a battle drops only that chart", () => {
  const none = unitStory([]);
  assert.equal(none.totals.battles, 0);
  assert.equal(none.totals.defeats, null);
  assert.deepEqual(none.series, []);
  const story = unitStory([battle("a", "1"), battle("b", "2", { now: { hp: 22, str: 6, dex: 5, spd: 7, def: 4, res: 3 } })]);
  assert.ok(!story.series.some((s) => s.key === "mag"));
  assert.ok(story.series.some((s) => s.key === "str"));
});

test("gains in words skip nothing gained, and chart points span the box", () => {
  assert.equal(gainsText({}), "");
  assert.equal(gainsText({ hp: 1, res: 2, lck: 0 }), "HP +1, Res +2");
  assert.equal(sparkPoints([1, 3, 2], 100, 20), "0,20 50,0 100,10");
  assert.equal(sparkPoints([4, 4], 100, 20), "0,10 100,10");
  assert.equal(sparkPoints([7], 100, 20), "50,10");
  assert.equal(sparkPoints([], 100, 20), "");
});
