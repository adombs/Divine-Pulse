import test from "node:test";
import assert from "node:assert/strict";
import { gameDate, professorText } from "../src/gameCalendar.ts";

test("the date reads as the game's month and day", () => {
  assert.equal(gameDate({ month: 7, day: 26 }), "July 26");
  assert.equal(gameDate({ month: 12, day: 1 }), "December 1");
  assert.equal(gameDate({ month: 9, day: 5 }, true), "Sep 5");
});

test("the professor level says how far the next one is", () => {
  assert.equal(professorText({ professor: { level: "D+", exp: 4010, next_at: 6400 } }), "Professor level D+: 2,390 experience to the next (4,010 of 6,400)");
  assert.equal(professorText({ professor: { level: "A+", exp: 50000, next_at: null } }), "Professor level A+, the highest");
});
