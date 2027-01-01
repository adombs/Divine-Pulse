import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// The real scenario table, through the project's TS resolver.
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { ROUTE_CHAPTERS, progressText, runProgress } = await vite.ssrLoadModule("/src/components/battle/scenarios.ts");
const { runRecap, storyWon, MAX_TEAM } = await vite.ssrLoadModule("/src/components/battle/runRecap.ts");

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
  assert.equal(progressText(eagles), "Chapter 4");
  assert.equal(progressText(runProgress({ scenario: 2 }, null)), "Chapter 2");
});

test("a finished run, and battles that aren't story chapters", () => {
  assert.equal(progressText(runProgress({ scenario: 29 }, "vw")), "All 22 chapters");
  assert.equal(progressText(runProgress({ scenario: 37 }, "cf")), "All 18 chapters");
  assert.equal(runProgress({ scenario: 88 }, "vw"), null, "a Cindered Shadows chapter doesn't count");
  assert.equal(runProgress({ scenario: 64 }, "vw"), null, "an auxiliary battle isn't a chapter");
  assert.equal(runProgress(null, "vw"), null);
});

const fighter = (key, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), class_name: "Fighter", start_level: 1, level: 5, start: {}, now: {}, on_map: true, hp: 20, gains: {}, level_ups: 0, weapon_uses: 0, spells_cast: 0, item_uses: 0, defeats: 0, damage_dealt: 0, ...extra });
const fought = (day, scenario, units, extra = {}) => ({ id: `b${day}`, run_id: "r", scenario, map_name: `Map ${scenario}`, started_at: `2026-03-${String(day).padStart(2, "0")}T12:00:00Z`, ended_at: `2026-03-${String(day).padStart(2, "0")}T13:00:00Z`,
  active: false, seconds: 600, turn: 8, divine_pulses: 0, enemies_start: 10, enemies_now: 0, enemies_defeated: 10, units, events: [], log: [], branches: [], enemy_stats: {}, enemy_labels: {}, map_steps: [], trend: [], ...extra });

test("a finished run's recap: its numbers, team, hardest battle, the lost and the rules", () => {
  const battles = [
    fought(1, 7, [fighter("felix", { defeats: 4, damage_dealt: 90 }), fighter("ashe", { on_map: false })], { divine_pulses: 2 }),
    fought(2, 29, [fighter("felix", { defeats: 3, damage_dealt: 80, level: 40, class_name: "Swordmaster" }), fighter("guest", { guest: true }), fighter("helper", { adjutant_of: "felix" })], { turn: 12 }),
    fought(3, 64, [fighter("bernadetta")]),
    fought(4, 8, [fighter("felix")], { active: true, ended_at: null }),
  ];
  const roster = [{ key: "ashe", name: "Ashe", death: { battle_id: "b1", battle_name: "", turn: 3, step: null, by: null, at: "", manual: false } }, { key: "felix", name: "Felix" }];
  const f = runRecap({ name: " Ironman ", route: "vw", tags: ["Maddening"], battles, units: roster, rules: [{ name: "My own" }, { name: "Low man" }, { name: "No Divine Pulse" }], checks: [{ state: "unchecked" }, { state: "kept" }, { state: "broken" }] });
  assert.deepEqual([f.name, f.route, f.progress, f.share, f.done], ["Ironman", "Verdant Wind", "All 22 chapters", 1, true]);
  assert.deepEqual(f.stats.map((s) => `${s.label} ${s.value}`), ["Battles 3", "Turns 28", "In battle 30:00", "Kills 7", "Damage dealt 170", "Divine Pulses 2"]);
  assert.deepEqual(f.mvp, { name: "Felix", note: "MVP of 2 battles · 7 kills" });
  assert.deepEqual([f.hardest.label, f.hardest.title, f.hardest.note], ["Hardest battle", "Chapter 7: Map 7", "1 lost · 2 Divine Pulses · 8 turns · 10:00"]);
  assert.equal(f.lost, "Ashe");
  // The last chapter's team, not the side battle's after it; no guest and no adjutant.
  assert.deepEqual([f.team.title, f.team.units.map((u) => [u.name, u.className, u.level, u.lost])], ["Final team", [["Felix", "Swordmaster", 40, false]]]);
  // Those with a verdict first.
  assert.deepEqual(f.rules.list.map((r) => [r.name, r.kept]), [["Low man", true], ["No Divine Pulse", false], ["My own", null]]);
});

test("an unfinished run, one without falls or rules, and one with nothing yet", () => {
  const many = Array.from({ length: 14 }, (_, i) => fighter(`unit${String.fromCharCode(97 + i)}`));
  const f = runRecap({ route: "golden-deer", battles: [fought(1, 4, many)], units: [] });
  assert.deepEqual([f.name, f.route, f.progress, f.done, f.lost, f.mvp], ["Run", "Golden Deer", "Chapter 4 of 22", false, "No one", null]);
  assert.deepEqual([f.hardest.label, f.team.title, f.team.units.length, f.team.more, f.rules.list.length], ["Longest battle", "The team", MAX_TEAM, 2, 0]);
  const none = runRecap({ battles: [], units: [] });
  assert.deepEqual([none.route, none.progress, none.share, none.hardest, none.team.units, none.dates], ["", "", null, null, [], ""]);
});

test("the story is won once its last chapter is, not when that battle was lost or is still on", () => {
  const last = (extra) => [fought(1, 29, [fighter("felix")], extra)];
  assert.equal(storyWon(last({}), "vw"), true);
  assert.equal(storyWon(last({ enemies_now: 5, log: [{ kind: "fell" }] }), "vw"), false);
  assert.equal(storyWon(last({ active: true, ended_at: null }), "vw"), false);
  assert.equal(storyWon([fought(1, 7, [fighter("felix")])], "vw"), false);
});
