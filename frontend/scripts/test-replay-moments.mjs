import test from "node:test";
import assert from "node:assert/strict";
import { kindsOf, momentFilter, replayMoments, stepMoment } from "../src/components/battle/replayMoments.ts";

const row = (key, kind, beat, extra = {}) => ({ key, t: 0, kind, text: `${key} ${kind}`, branch: 0, beat, ...extra });
const pulses = [null, null, null, 0, null, null, null, null, null, null].map((pulse, i) => ({ pulse, t: i * 10 }));

test("falls, level-ups, Divine Pulses and bookmarks become moments in replay order", () => {
  const items = [row("lv", "level_up", 6), row("fell", "fell", 2), row("hit", "attack", 4), row("mark", "attack", 8)];
  const moments = replayMoments(items, pulses, new Set(["mark"]));
  assert.deepEqual(moments.map((m) => [m.beat, m.kind]), [[2, "fall"], [3, "pulse"], [6, "level"], [8, "bookmark"]]);
  assert.equal(moments[1].text, "Divine Pulse 1");
});

test("what a Divine Pulse undid isn't a moment, but a bookmark on it still is", () => {
  const items = [row("undone", "fell", 2, { branch: 1, key: "u" }), row("kept", "level_up", 5, { branch: 1 })];
  const moments = replayMoments(items, pulses, new Set(["kept"]));
  assert.deepEqual(moments.map((m) => [m.beat, m.kind]), [[3, "pulse"], [5, "bookmark"]]);
});

test("a row past the replay is left out; a double hit counts at its first beat once", () => {
  const items = [row("b", "fell", 42), row("c", "fell", undefined, { beats: [7, 8] }), row("d", "fell", 7)];
  assert.deepEqual(replayMoments(items, pulses).map((m) => [m.beat, m.kind]), [[3, "pulse"], [7, "fall"]]);
});

test("a level-up, logged with no beat of its own, is at the last beat up to its time", () => {
  const items = [row("lv", "level_up", null, { t: 55 }), row("early", "level_up", null, { t: -1 }), row("undone", "level_up", null, { t: 20, branch: 2 })];
  assert.deepEqual(replayMoments(items, pulses).map((m) => [m.beat, m.kind]), [[3, "pulse"], [5, "level"]]);
});

test("previous and next step past the beat shown, among the kinds picked, from the end when showing now", () => {
  const moments = replayMoments([row("f", "fell", 2), row("l", "level_up", 6)], pulses);
  const all = kindsOf("all");
  assert.equal(stepMoment(moments, 0, 10, 1, all).beat, 2);
  assert.equal(stepMoment(moments, 2, 10, 1, all).beat, 3);
  assert.equal(stepMoment(moments, 6, 10, 1, all), null);
  assert.equal(stepMoment(moments, 6, 10, -1, all).beat, 3);
  assert.equal(stepMoment(moments, null, 10, -1, all).beat, 6);
  assert.equal(stepMoment(moments, 2, 10, -1, all), null);
  assert.equal(stepMoment(moments, 0, 10, 1, kindsOf("level")).beat, 6);
});

test("the kept choice falls back to every kind", () => {
  assert.equal(momentFilter("fall"), "fall");
  assert.equal(momentFilter(""), "all");
  assert.equal(momentFilter("nonsense"), "all");
  assert.deepEqual([...kindsOf("all")], ["fall", "level", "pulse", "bookmark"]);
});
