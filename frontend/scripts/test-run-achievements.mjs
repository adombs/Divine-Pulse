import test from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS, runAchievements } from "../src/components/battle/runAchievements.ts";
import { wasCleared } from "../src/battleCleared.ts";

let n = 0;
const battle = (extra = {}) => ({ id: `b${++n}`, divine_pulses: 0, units: [], log: [], scenario: 3, ...extra });
const entry = (b, { before = [], during = [] } = {}) => ({ battle: b, title: b.id, before, during });
const fell = (name, lost = false) => ({ kind: "fell", name, by: null, turn: 1, lost });
const chapter = (b) => b.scenario < 38;
const byId = (list) => Object.fromEntries(list.map((a) => [a.id, a]));
const defeats = (key, count) => Array.from({ length: count }, () => ({ kind: "defeat", actor_id: `a:${key}` }));

test("nothing recorded: every achievement open, in order", () => {
  const all = runAchievements([], chapter);
  assert.deepEqual(all.map((a) => a.id), ACHIEVEMENTS.map((a) => a.id));
  assert.ok(all.every((a) => a.earned === null));
});

test("chapter goals are earned by the first chapter that meets them, never by a side battle", () => {
  const side = battle({ scenario: 50 });
  const rough = battle({ divine_pulses: 2 });
  const clean = battle();
  const a = byId(runAchievements([entry(side), entry(rough, { during: [fell("Hilda")] }), entry(clean)], chapter));
  assert.equal(a.flawless.earned, clean);
  assert.equal(a["no-pulse"].earned, clean);
  assert.equal(a["clean-sweep"].earned, clean);
  const b = byId(runAchievements([entry(rough)], chapter));
  assert.equal(b.flawless.earned, rough);
  assert.equal(b["no-pulse"].earned, null);
});

test("one unit with five defeats in a battle, and a hundred foes over the run", () => {
  const big = battle({ log: [...defeats("claude", 5), { kind: "defeat", actor_id: "e:12" }] });
  const a = byId(runAchievements([entry(big)], chapter));
  assert.equal(a["one-unit-army"].earned, big);
  assert.deepEqual(a.hundred.progress, { have: 5, need: 100 });
  const many = Array.from({ length: 25 }, () => battle({ log: defeats("byleth", 4) }));
  const b = byId(runAchievements(many.map((x) => entry(x)), chapter));
  assert.equal(b.hundred.earned, many[24]);
  assert.equal(b["one-unit-army"].earned, null);
});

test("streaks: five in a row without a fall, ten without a loss for good", () => {
  const list = Array.from({ length: 11 }, () => battle());
  const entries = list.map((b, i) => entry(b, { during: i === 2 ? [fell("Leonie")] : [] }));
  const a = byId(runAchievements(entries, chapter));
  assert.equal(a.steady.earned, list[7]);
  assert.equal(a.careful.earned, list[9]);
  const lost = byId(runAchievements([entry(battle(), { during: [fell("Leonie", true)] }), ...list.slice(0, 9).map((b) => entry(b))], chapter));
  assert.equal(lost.careful.earned, null);
  assert.deepEqual([lost.careful.progress, lost.careful.missed], [null, true]);
});

test("army size and levels come from the units, masteries from the chronicle", () => {
  const units = Array.from({ length: 15 }, (_, i) => ({ key: `u${i}` }));
  const first = battle({ units: units.slice(0, 10).concat([{ key: "guest", guest: true }]) });
  const second = battle({ units: units.slice(5).map((u, i) => ({ ...u, level: i ? 12 : 20 })) });
  const a = byId(runAchievements([
    entry(first),
    entry(second, { before: [{ kind: "mastered", name: "Felix", classes: ["Myrmidon"] }] }),
  ], chapter));
  assert.equal(a.army.earned, second);
  assert.equal(a.mastery.earned, second);
  assert.equal(a["level-20"].earned, second);
  assert.equal(a["level-30"].earned, null);
  const b = byId(runAchievements([entry(first)], chapter));
  assert.deepEqual(b.army.progress, { have: 10, need: 15 });
});

test("an army first recorded past level 20 has the achievement, without a milestone", () => {
  const b = battle({ units: [{ key: "flayn", level: 25 }] });
  const a = byId(runAchievements([entry(b)], chapter));
  assert.equal(a["level-20"].earned, b);
  assert.deepEqual(a["level-30"].progress, { have: 25, need: 30 });
});

test("a battle quit, restarted or lost earns no chapter goal and no streak", () => {
  const quit = () => battle({ scenario: 82, enemies_start: 20, enemies_now: 20, enemies_defeated: 0 });
  const lost = battle({ scenario: 12, enemies_start: 49, enemies_now: 48, enemies_defeated: 1, log: [{ kind: "fell" }] });
  const a = byId(runAchievements([...Array.from({ length: 12 }, quit), lost].map((b) => entry(b)), chapter));
  for (const id of ["flawless", "no-pulse", "clean-sweep", "steady", "careful"]) assert.equal(a[id].earned, null, id);
});

test("which recordings are clears", () => {
  const b = (scenario, start, now, defeated, last = "phase") => ({ scenario, enemies_start: start, enemies_now: now, enemies_defeated: defeated, log: [{ kind: last }] });
  assert.equal(wasCleared(b(82, 20, 0, 20)), true);
  assert.equal(wasCleared(b(0, 0, 0, 7)), true); // the start wasn't read
  assert.equal(wasCleared(b(3, 30, 25, 5, "defeat")), true); // a chapter won by defeating its commander
  assert.equal(wasCleared(b(3, 20, 20, null)), true); // not read
  assert.equal(wasCleared(b(82, 20, 16, 4, "defeat")), false);
  assert.equal(wasCleared(b(83, 20, 1, 19, "fell")), false);
  assert.equal(wasCleared(b(3, 20, 20, 0)), false);
});

test("a run first tracked with its army past a level earns it at once; a guest's level doesn't count", () => {
  const first = battle({ units: [{ key: "felix", level: 24 }, { key: "guest", guest: true, level: 40 }] });
  const second = battle({ units: [{ key: "felix", level: 30 }] });
  const a = byId(runAchievements([entry(first), entry(second)], chapter));
  assert.equal(a["level-20"].earned, first);
  assert.equal(a["level-30"].earned, second);
});
