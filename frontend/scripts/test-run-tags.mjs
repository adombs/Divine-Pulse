import test from "node:test";
import assert from "node:assert/strict";
import { MAX_TAGS, TAG_LEN, cleanTags, runsWithTag, tagError, tagSuggestions, tagsInUse } from "../src/runTags.ts";

const RUNS = [
  { id: "a", tags: ["Maddening", "Ironman"] },
  { id: "b", tags: ["maddening"] },
  { id: "c", tags: [] },
  { id: "d" }, // a run listed before tags existed
];

test("tags are kept clean like the backend keeps them", () => {
  assert.deepEqual(cleanTags(["  Maddening ", "", "maddening", "Iron   man"]), ["Maddening", "Iron man"]);
  assert.equal(cleanTags(Array.from({ length: 9 }, (_, i) => `t${i}`)).length, MAX_TAGS);
});

test("a new tag is refused when too long, already there or one too many", () => {
  assert.equal(tagError("Blind", ["Maddening"]), null);
  assert.equal(tagError("   ", ["Maddening"]), null);
  assert.match(tagError("x".repeat(TAG_LEN + 1), []), /at most 24 characters/);
  assert.match(tagError(" MADDENING ", ["Maddening"]), /already has/);
  assert.match(tagError("New", ["1", "2", "3", "4", "5", "6"]), /at most 6 tags/);
});

test("tags in use come most used first, one spelling each", () => {
  assert.deepEqual(tagsInUse(RUNS), ["Maddening", "Ironman"]);
});

test("suggestions skip the run's own tags and repeat nothing", () => {
  const offered = tagSuggestions(RUNS, ["ironman"]);
  assert.equal(offered[0], "Maddening");
  assert.ok(!offered.some((t) => t.toLowerCase() === "ironman"));
  assert.equal(new Set(offered.map((t) => t.toLowerCase())).size, offered.length);
  assert.ok(offered.includes("Blind"));
});

test("filtering by tag ignores case; no tag lists every run", () => {
  assert.deepEqual(runsWithTag(RUNS, "MADDENING").map((r) => r.id), ["a", "b"]);
  assert.deepEqual(runsWithTag(RUNS, null).map((r) => r.id), ["a", "b", "c", "d"]);
  assert.deepEqual(runsWithTag(RUNS, "Blind"), []);
});
