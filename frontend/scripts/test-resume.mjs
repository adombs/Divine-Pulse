import test from "node:test";
import assert from "node:assert/strict";
import { placeToKeep, readLastPlace, resumeRoute } from "../src/resume.ts";

test("the place kept is the run and its address, not Settings", () => {
  assert.deepEqual(placeToKeep({ page: "roster", tab: "compare-units", id: "hilda" }, "run-a"), { run: "run-a", hash: "#/roster/compare-units/hilda" });
  assert.deepEqual(placeToKeep({ page: "battle", id: "b1", q: "t3" }, "run-a"), { run: "run-a", hash: "#/battle/b1?q=t3" });
  assert.equal(placeToKeep({ page: "settings", tab: "storage" }, "run-a"), null);
  assert.equal(placeToKeep({ page: "roster" }, null), null);
});

test("only a kept place of our own shape is read", () => {
  assert.deepEqual(readLastPlace(JSON.stringify({ run: "run-a", hash: "#/history" })), { run: "run-a", hash: "#/history" });
  assert.equal(readLastPlace(null), null);
  assert.equal(readLastPlace("not json"), null);
  assert.equal(readLastPlace(JSON.stringify({ run: "run-a", hash: "https://example.com" })), null);
  assert.equal(readLastPlace(JSON.stringify({ run: "", hash: "#/roster" })), null);
  assert.equal(readLastPlace(JSON.stringify(["run-a", "#/roster"])), null);
});

test("it reopens only for the run still active and still there", () => {
  const place = { run: "run-a", hash: "#/roster/armory/leonie" };
  assert.deepEqual(resumeRoute(place, ["run-a", "run-b"], "run-a"), { page: "roster", tab: "armory", id: "leonie", q: undefined });
  // Another run became active (a save prompt, another window): stay on Home.
  assert.equal(resumeRoute(place, ["run-a", "run-b"], "run-b"), null);
  // The run was deleted.
  assert.equal(resumeRoute(place, ["run-b"], "run-a"), null);
  assert.equal(resumeRoute(place, ["run-a"], null), null);
  assert.equal(resumeRoute(null, ["run-a"], "run-a"), null);
  // An address that no longer means a page opens Home.
  assert.deepEqual(resumeRoute({ run: "run-a", hash: "#/nowhere" }, ["run-a"], "run-a").page, "home");
});
