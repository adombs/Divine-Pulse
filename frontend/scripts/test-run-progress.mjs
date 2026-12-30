import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// The real scenario table, through the project's TS resolver.
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { ROUTE_CHAPTERS, progressText, routeOf, runProgress } = await vite.ssrLoadModule("/src/components/battle/scenarios.ts");

test("each route's last chapter comes from its battles", () => {
  assert.deepEqual(ROUTE_CHAPTERS, { cf: 18, am: 22, vw: 22, ss: 21 });
});

test("a run's chapter out of its route's, by route or by house", () => {
  assert.deepEqual(runProgress({ scenario: 7 }, "am"), { chapter: 7, of: 22, routeKnown: true, done: false });
  assert.equal(progressText(runProgress({ scenario: 7 }, "am")), "Chapter 7 of 22");
  // Golden Deer and Blue Lions settle the route; Black Eagles doesn't.
  assert.equal(progressText(runProgress({ scenario: 4 }, "golden-deer")), "Chapter 4 of 22");
  assert.equal(progressText(runProgress({ scenario: 4 }, "blue-lions")), "Chapter 4 of 22");
  assert.equal(progressText(runProgress({ scenario: 33 }, "cf")), "Chapter 14 of 18");
  // A route-specific Part II chapter: Merceus is chapter 18 on Verdant Wind.
  assert.equal(runProgress({ scenario: 19 }, "vw").chapter, 18);
});

test("the prologue, and Part I before the route is chosen", () => {
  assert.equal(progressText(runProgress({ scenario: 0 }, "vw")), "Prologue · 22 chapters");
  const eagles = runProgress({ scenario: 4 }, "black-eagles");
  assert.deepEqual(eagles, { chapter: 4, of: 22, routeKnown: false, done: false });
  assert.equal(progressText(eagles), "Chapter 4 · route not chosen yet");
  assert.equal(progressText(runProgress({ scenario: 2 }, null)), "Chapter 2 · route not chosen yet");
});

test("a finished run, and battles that aren't story chapters", () => {
  assert.equal(progressText(runProgress({ scenario: 29 }, "vw")), "All 22 chapters");
  assert.equal(progressText(runProgress({ scenario: 37 }, "cf")), "All 18 chapters");
  assert.equal(runProgress({ scenario: 88 }, "vw"), null, "a Cindered Shadows chapter doesn't count");
  assert.equal(runProgress({ scenario: 64 }, "vw"), null, "an auxiliary battle isn't a chapter");
  assert.equal(runProgress(null, "vw"), null);
});

test("a battle's route comes from the game's IDs, so it is the same in every game language", () => {
  const battle = (scenario, units) => ({ scenario, route: null, units: units.map(([character, name, class_id, class_name]) => ({ key: name, character, name, class_id, class_name, guest: false })) });
  assert.equal(routeOf(battle(19, [[10, "ドロテア", 0, "平民"], [11, "ペトラ", 0, "貴族"]])), "ss");
  assert.equal(routeOf(battle(61, [[2, "Edelgard", 40, "Kaiserin"]])), "cf");
  assert.equal(routeOf(battle(61, [[2, "Edelgard", 1, "Adlige"]])), undefined);
  // Saved before IDs were kept: English names still count.
  assert.equal(routeOf(battle(61, [[null, "Dimitri", null, "Great Lord"]])), "am");
});
