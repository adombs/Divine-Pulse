import test from "node:test";
import assert from "node:assert/strict";
import { clearStanding, personalBests, recordKey } from "../src/battleRecords.ts";

let n = 0;
const clear = (run, scenario, turn, seconds, extra = {}) => {
  n += 1;
  return { run_id: run, run_name: `Run ${run}`, battle_id: `b${n}`, scenario, quest: null, map_name: "", turn, seconds, started_at: `2026-01-${String(n).padStart(2, "0")}T10:00:00Z`, divine_pulses: 0, route: null, ...extra };
};

test("each battle's fewest turns and fastest clear, over every run", () => {
  n = 0;
  const records = [clear("a", 3, 8, 900), clear("b", 3, 6, 1200), clear("a", 3, 6, 1000), clear("b", 3, 9, 600), clear("a", 5, 12, 2000)];
  const [three, five] = personalBests(records);
  assert.equal(three.key, "3:");
  assert.equal(three.fewestTurns.battle_id, "b3", "ties on turns go to the faster");
  assert.equal(three.fastest.battle_id, "b4");
  assert.equal(three.clears, 4);
  assert.equal(three.runs, 2);
  assert.equal(three.latest.battle_id, "b4");
  assert.equal(five.clears, 1);
});

test("quest battles on the same map are their own battle", () => {
  n = 0;
  assert.notEqual(recordKey({ scenario: 60, quest: 95 }), recordKey({ scenario: 60, quest: null }));
  const bests = personalBests([clear("a", 60, 5, 500, { quest: 95 }), clear("a", 60, 4, 400)]);
  assert.equal(bests.length, 2);
});

test("how a clear stands against the others", () => {
  n = 0;
  const records = [clear("a", 3, 8, 900), clear("b", 3, 6, 1200)];
  const mine = { id: "now", scenario: 3, quest: null, turn: 5, seconds: 1000 };
  const s = clearStanding(records, mine);
  assert.equal(s.bestTurns.battle_id, "b2");
  assert.equal(s.bestTime.battle_id, "b1");
  assert.equal(s.recordTurns, true);
  assert.equal(s.recordTime, false);
  // Its own stored copy isn't one of the others.
  const own = clearStanding(records, { id: "b2", scenario: 3, turn: 6, seconds: 1200 });
  assert.equal(own.bestTurns.battle_id, "b1");
  assert.equal(own.recordTurns, true);
  // A first clear, and a battle whose scenario wasn't read.
  assert.deepEqual(clearStanding(records, { id: "x", scenario: 9, turn: 3, seconds: 10 }), { bestTurns: null, bestTime: null, recordTurns: true, recordTime: true });
  assert.equal(clearStanding(records, { id: "x", scenario: null, turn: 3, seconds: 10 }), null);
});
