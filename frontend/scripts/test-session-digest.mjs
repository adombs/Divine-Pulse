import test from "node:test";
import assert from "node:assert/strict";
import { runChronicle } from "../src/components/battle/runChronicle.ts";
import { battleFacts, digestSummary, lastSession, sessionDigest } from "../src/components/battle/sessionDigest.ts";

const unit = (key, cls, start, level = start, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), class_name: cls, start_level: start, level, on_map: true, hp: 20, ...extra });
const battle = (id, start, end, units, extra = {}) => ({ id, started_at: start, ended_at: end, active: false, seconds: 600, divine_pulses: 0, turn: 8, units, ...extra });
const name = (b) => ({ title: `Battle ${b.id}` });

test("a session is the newest stretch of battles without a long break", () => {
  const a = battle("a", "2026-01-01T10:00:00Z", "2026-01-01T10:30:00Z", [unit("byleth", "Commoner", 1)]);
  const b = battle("b", "2026-01-02T18:00:00Z", "2026-01-02T18:40:00Z", [unit("byleth", "Commoner", 2)]);
  const c = battle("c", "2026-01-02T20:00:00Z", "2026-01-02T20:30:00Z", [unit("byleth", "Commoner", 3)]);
  const entries = runChronicle([c, a, b], [], name);
  assert.deepEqual(lastSession(entries).map((e) => e.battle.id), ["b", "c"]);
  assert.deepEqual(lastSession(entries.slice(0, 1)).map((e) => e.battle.id), ["a"]);
  assert.deepEqual(lastSession([]), []);
  assert.equal(sessionDigest([]), null);
});

test("the digest: battles, level-ups, who joined, class changes", () => {
  const a = battle("a", "2026-01-01T10:00:00Z", "2026-01-01T10:30:00Z", [unit("byleth", "Commoner", 1, 2), unit("hilda", "Noble", 1, 1)]);
  const b = battle("b", "2026-01-05T18:00:00Z", "2026-01-05T18:40:00Z", [unit("byleth", "Commoner", 2, 4), unit("hilda", "Fighter", 1, 3), unit("guest", "Thief", 5, 9, { guest: true })], { turn: 12 });
  const c = battle("c", "2026-01-05T19:00:00Z", "2026-01-05T19:30:00Z", [unit("byleth", "Commoner", 4, 5), unit("hilda", "Fighter", 3, 3), unit("lysithea", "Noble", 2, 2, { hp: 0 })], { turn: 1 });
  const d = sessionDigest(runChronicle([a, b, c], [], name));
  assert.equal(d.key, "c");
  assert.deepEqual(d.battles.map((x) => [x.title, battleFacts(x)]), [["Battle b", "12 turns, no one fell"], ["Battle c", "1 turn, 1 fall"]]);
  assert.deepEqual(d.levels, [{ name: "Byleth", from: 2, to: 5 }, { name: "Hilda", from: 1, to: 3 }]);
  assert.deepEqual(d.joined, ["Lysithea"]);
  assert.deepEqual(d.classes, [{ name: "Hilda", from: "Noble", to: "Fighter" }]);
  assert.deepEqual(d.mastered, []);
  assert.equal(digestSummary(d), "2 battles · 5 level-ups · 1 fall · Lysithea joined · 1 class change");
});

test("the run's first battle names the army, not who joined", () => {
  const a = battle("a", "2026-01-01T10:00:00Z", "2026-01-01T10:30:00Z", [unit("byleth", "Commoner", 1)], { turn: null });
  const d = sessionDigest(runChronicle([a], [], name));
  assert.deepEqual(d.joined, []);
  assert.equal(battleFacts(d.battles[0]), "no one fell");
  assert.equal(digestSummary(d), "1 battle");
});
