import test from "node:test";
import assert from "node:assert/strict";
import { clearStanding, hasRepeats, personalBests, recordKey, runBests } from "../src/battleRecords.ts";
import { nextChapterClears } from "../src/nextChapter.ts";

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

test("there is a best to show once any battle was cleared twice", () => {
  n = 0;
  assert.equal(hasRepeats([]), false);
  assert.equal(hasRepeats([clear("a", 3, 8, 900), clear("b", 4, 6, 1200), clear("a", 60, 5, 500, { quest: 95 }), clear("a", 60, 4, 400)]), false);
  assert.equal(hasRepeats([clear("a", 3, 8, 900), clear("b", 3, 6, 1200)]), true);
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

test("this run's battles in the order it fought them, its clear beside the best", () => {
  n = 0;
  const records = [
    clear("old", 5, 9, 900), clear("old", 3, 7, 800),
    clear("mine", 5, 10, 700), clear("mine", 3, 6, 1000), clear("mine", 5, 8, 950),
    clear("mine", 8, 12, 1200), // cleared only once anywhere: left out
    clear("old", 4, 5, 400), // not fought this run: left out
  ];
  const rows = runBests(records, "mine");
  assert.deepEqual(rows.map((r) => r.key), ["5:", "3:"], "in the order this run first cleared them");
  const [five, three] = rows;
  assert.equal(five.mine.battle_id, "b5", "this run's fewest turns");
  assert.equal(five.record, true);
  assert.equal(five.fastest.battle_id, "b3", "the fastest stays every run's");
  assert.equal(five.clears, 3);
  assert.equal(three.mine.turn, 6);
  assert.equal(three.record, true);
  // Another run holding the record.
  const other = runBests([clear("old", 3, 4, 500), clear("mine", 3, 6, 400)], "mine");
  assert.equal(other[0].record, false);
  assert.equal(other[0].fewestTurns.run_id, "old");
  // A battle cleared twice in this run alone counts; a run with no clears has none.
  assert.equal(runBests([clear("mine", 2, 6, 400), clear("mine", 2, 5, 500)], "mine")[0].mine.turn, 5);
  assert.deepEqual(runBests(records, "nobody"), []);
});

// The next chapter (nextChapter.ts), from the same records.

// A stand-in for scenarios.ts: scenario n is chapter n in Part I; from 12 on, scenarios differ by route.
const PART_TWO = { 13: { vw: 13, am: 13 }, 31: { cf: 13 }, 14: { vw: 14 } };
const chapterOf = (s, route) => (s <= 12 ? s : PART_TWO[s]?.[route ?? ""]);
const nextRec = (run_id, scenario, turn, extra = {}) => ({ run_id, run_name: run_id, battle_id: `${run_id}-${scenario}-${turn}`, scenario, quest: null, map_name: "", turn, seconds: turn * 60, started_at: "2026-12-01", divine_pulses: 0, route: null, ...extra });

test("the next chapter's clears in other runs, fewest turns first", () => {
  const records = [nextRec("old-1", 5, 14), nextRec("old-2", 5, 11), nextRec("mine", 5, 20), nextRec("old-1", 6, 9), nextRec("old-3", 5, 12, { quest: 7 })];
  const next = nextChapterClears({ id: "mine", route: "golden-deer", last_chapter: { scenario: 4 } }, records, chapterOf);
  assert.equal(next.chapter, 5);
  // The run's own clear and a quest on the same map are left out.
  assert.deepEqual(next.clears.map((c) => c.battle_id), ["old-2-5-11", "old-1-5-14"]);
  assert.equal(next.runs, 2);
});

test("after the routes part, only clears on a route the run can be on", () => {
  const records = [nextRec("deer", 13, 10, { route: "vw" }), nextRec("lions", 13, 8, { route: "am" }), nextRec("eagles", 31, 7, { route: "cf" })];
  const deer = nextChapterClears({ id: "mine", route: "golden-deer", last_chapter: { scenario: 12 } }, records, chapterOf);
  assert.deepEqual(deer.clears.map((c) => c.run_id), ["deer"]);
  const vw = nextChapterClears({ id: "mine", route: "vw", last_chapter: { scenario: 12 } }, records, chapterOf);
  assert.deepEqual(vw.clears.map((c) => c.run_id), ["deer"]);
  const eagles = nextChapterClears({ id: "mine", route: "black-eagles", last_chapter: { scenario: 12 } }, records, chapterOf);
  assert.deepEqual(eagles.clears.map((c) => c.run_id), ["eagles"]);
  // Records carry their run's route or house, as GET /battles/records gives them.
  const byHouse = [nextRec("deer", 13, 10, { route: "golden-deer" }), nextRec("lions", 13, 8, { route: "blue-lions" })];
  assert.deepEqual(nextChapterClears({ id: "mine", route: "golden-deer", last_chapter: { scenario: 12 } }, byHouse, chapterOf).clears.map((c) => c.run_id), ["deer"]);
});

test("nothing before the first main battle, past what is known, or never cleared elsewhere", () => {
  assert.equal(nextChapterClears({ id: "mine", route: null, last_chapter: null }, [nextRec("old", 1, 5)], chapterOf), null);
  assert.equal(nextChapterClears({ id: "mine", route: "vw", last_chapter: { scenario: 99 } }, [], chapterOf), null);
  assert.equal(nextChapterClears({ id: "mine", route: null, last_chapter: { scenario: 3 } }, [nextRec("mine", 4, 9)], chapterOf), null);
});
