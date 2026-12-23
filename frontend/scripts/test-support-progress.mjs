import test from "node:test";
import assert from "node:assert/strict";
import { pairProgress, progressText, supportPoints } from "../src/reference/supportProgress.ts";

const pair = (ranks = ["C", "B", "A"], ids = [2, 4]) => ({ a: "A", b: "B", ranks, ids, avail: {}, notes: [] });
const at = (points, ranks) => pairProgress(pair(ranks), supportPoints([{ a: 2, b: 4, points }]));

test("a rank is reached above its threshold, and waiting exactly on it", () => {
  assert.deepEqual(at(99), { points: 99, rank: null, ready: null, next: { rank: "C", at: 100 } });
  assert.deepEqual(at(100), { points: 100, rank: null, ready: "C", next: null });
  assert.deepEqual(at(101), { points: 101, rank: "C", ready: null, next: { rank: "B", at: 300 } });
  assert.deepEqual(at(300), { points: 300, rank: "C", ready: "B", next: null });
  assert.deepEqual(at(601), { points: 601, rank: "A", ready: null, next: null });
});

test("a pair stops at its own highest rank", () => {
  assert.deepEqual(at(301, ["C", "B"]), { points: 301, rank: "B", ready: null, next: null });
  // Plus ranks and S have no points of their own.
  assert.deepEqual(at(600, ["C", "C+", "B", "S"]), { points: 600, rank: "B", ready: null, next: null });
});

test("a pair without points in a run that was read has none; one never read is unknown", () => {
  assert.equal(pairProgress(pair(), supportPoints([])).points, 0);
  assert.equal(pairProgress(pair(), supportPoints(null)), null);
  assert.equal(pairProgress({ ...pair(), ids: undefined }, supportPoints([])), null);
});

test("a pair is found whichever way round the game has it", () => {
  assert.equal(pairProgress(pair(undefined, [4, 2]), supportPoints([{ a: 2, b: 4, points: 7 }])).points, 7);
});

test("progress reads as a sentence", () => {
  assert.equal(progressText(at(40)), "No rank yet, 40 of 100 points to C");
  assert.equal(progressText(at(212)), "C, 212 of 300 points to B");
  assert.equal(progressText(at(300)), "B conversation waiting (now C)");
  assert.equal(progressText(at(601)), "A, 601 points");
});
