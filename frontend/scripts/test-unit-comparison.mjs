import test from "node:test";
import assert from "node:assert/strict";
import { bestMarks, comparePicksKey, compareUnits, initialPicks, MAX_COMPARED, picksFrom, readKeptPicks, togglePick } from "../src/unitComparison.ts";

const unit = (key, extra = {}) => ({
  key, values: { hp: 30, str: 12 }, ebst: 20, personal: null, cls: null, skills: {}, mastered: null, run: null, ...extra,
});
const rowOf = (sections, id) => sections.flatMap((s) => s.rows).find((r) => r.id === id);

test("the highest figure is best, ties too, and only when units differ", () => {
  assert.deepEqual(bestMarks([5, 9, 9]), [false, true, true]);
  assert.deepEqual(bestMarks([5, 5]), [false, false]);
  assert.deepEqual(bestMarks([5, null]), [false, false]);
  assert.deepEqual(bestMarks([null, 3, 1]), [false, true, false]);
  assert.deepEqual(bestMarks([1, 2], "none"), [false, false]);
});

test("stats and eBST line up, with the best marked", () => {
  const sections = compareUnits([unit("a", { values: { hp: 30, str: 15 }, ebst: 21.25 }), unit("b", { values: { hp: 34, str: 15 }, ebst: 19 })], (n) => n.toFixed(1));
  assert.deepEqual(sections.map((s) => s.id), ["stats", "growths", "skills", "run"]);
  assert.deepEqual(rowOf(sections, "hp").best, [false, true]);
  assert.deepEqual(rowOf(sections, "str").best, [false, false]);
  const ebst = rowOf(sections, "ebst");
  assert.deepEqual(ebst.cells.map((c) => c.text), ["21.3", "19.0"]);
  assert.deepEqual(ebst.best, [true, false]);
  // A stat the unit doesn't have reads as unknown.
  assert.equal(rowOf(sections, "cha").cells[0].value, null);
});

test("growths add the class's to the character's own, and say so", () => {
  const a = unit("a", { personal: { hp: 40, str: 50 }, cls: { name: "Swordmaster", growths: { hp: 10, str: -5 } } });
  const b = unit("b", { personal: { hp: 60, str: 30 } });
  const c = unit("c");
  const sections = compareUnits([a, b, c]);
  const hp = rowOf(sections, "growth-hp");
  assert.deepEqual(hp.cells.map((x) => x.value), [50, 60, null]);
  assert.equal(hp.cells[0].title, "40% personal + 10% Swordmaster");
  assert.equal(rowOf(sections, "growth-str").cells[0].title, "50% personal − 5% Swordmaster");
  assert.deepEqual(hp.best, [false, true, false]);
  const total = rowOf(sections, "growth-personal");
  assert.deepEqual(total.cells.map((x) => x.value), [90, 90, null]);
  assert.deepEqual(total.best, [false, false, false]);
});

test("skills compare by rank, then EXP; only skills someone has show", () => {
  const a = unit("a", { skills: { sword: { rank: "B", exp: 10 }, lance: { rank: "E", exp: 0 } }, mastered: ["Myrmidon"] });
  const b = unit("b", { skills: { sword: { rank: "B", exp: 40 }, lance: { rank: "E", exp: 0 } }, mastered: [] });
  const sections = compareUnits([a, b]);
  const skills = sections.find((s) => s.id === "skills").rows.map((r) => r.id);
  assert.deepEqual(skills, ["skill-sword", "mastered"]);
  const sword = rowOf(sections, "skill-sword");
  assert.deepEqual(sword.cells.map((x) => x.text), ["B", "B"]);
  assert.deepEqual(sword.best, [false, true]);
  assert.equal(sword.cells[1].title, "B, 40 EXP within this rank");
  const mastered = rowOf(sections, "mastered");
  assert.deepEqual(mastered.best, [true, false]);
  assert.equal(mastered.cells[0].title, "Myrmidon");
  assert.equal(mastered.cells[1].title, "None yet");
});

test("the run's figures: unknown before the battles are read; damage taken and battles aren't marked", () => {
  const run = (score, defeats, taken) => ({ score, battles: 3, defeats, damage_dealt: 100, damage_taken: taken });
  const sections = compareUnits([unit("a", { run: run(20, 4, 50) }), unit("b", { run: run(25, 2, 10) }), unit("c")]);
  assert.deepEqual(rowOf(sections, "score").best, [false, true, false]);
  assert.deepEqual(rowOf(sections, "defeats").best, [true, false, false]);
  assert.deepEqual(rowOf(sections, "damage-taken").best, [false, false, false]);
  assert.deepEqual(rowOf(sections, "battles").best, [false, false, false]);
  assert.equal(rowOf(sections, "score").cells[2].value, null);
});

test("the window opens with the picked unit and the next, or what was compared last", () => {
  const listed = ["a", "b", "c", "d", "e"];
  assert.deepEqual(initialPicks(listed, "c"), ["c", "a"]);
  assert.deepEqual(initialPicks(listed, null), ["a", "b"]);
  assert.deepEqual(initialPicks(listed, "gone"), ["a", "b"]);
  assert.deepEqual(initialPicks(["a"], "a"), ["a"]);
  assert.deepEqual(initialPicks([], null), []);
  assert.deepEqual(initialPicks(listed, "a", ["d", "e", "d"]), ["d", "e"]);
  // Fewer than two of the last ones left on the Roster: start afresh.
  assert.deepEqual(initialPicks(listed, "b", ["d", "gone"]), ["b", "a"]);
});

test("picks are added up to the limit and taken out", () => {
  assert.deepEqual(togglePick(["a"], "b"), ["a", "b"]);
  assert.deepEqual(togglePick(["a", "b"], "a"), ["b"]);
  const full = Array.from({ length: MAX_COMPARED }, (_, i) => `u${i}`);
  assert.deepEqual(togglePick(full, "x"), full);
});

test("each run keeps its own picks", () => {
  assert.notEqual(comparePicksKey("run-a"), comparePicksKey("run-b"));
  assert.deepEqual(readKeptPicks(JSON.stringify(["d", "e", "d", 3, "", "f", "g", "h"])), ["d", "e", "f", "g"]);
  assert.deepEqual(readKeptPicks(null), []);
  assert.deepEqual(readKeptPicks("not json"), []);
  assert.deepEqual(readKeptPicks(JSON.stringify({ d: 1 })), []);
  // Another run's units aren't on this Roster, so its picks can't open here.
  assert.deepEqual(initialPicks(["a", "b", "c"], null, readKeptPicks(JSON.stringify(["x", "y"]))), ["a", "b"]);
  // A unit gone from the Roster is dropped; one left is not enough to reopen with.
  assert.deepEqual(initialPicks(["a", "b", "c"], null, readKeptPicks(JSON.stringify(["c", "gone", "a"]))), ["c", "a"]);
});

test("a card's Compare starts with that unit and the next one listed", () => {
  const listed = ["a", "b", "c"];
  assert.deepEqual(picksFrom(listed, "a"), ["a", "b"]);
  assert.deepEqual(picksFrom(listed, "b"), ["b", "c"]);
  assert.deepEqual(picksFrom(listed, "c"), ["c", "a"]);
  assert.deepEqual(picksFrom(["a"], "a"), ["a"]);
  assert.deepEqual(picksFrom(listed, "gone"), ["a", "b"]);
});
