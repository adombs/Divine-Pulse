import test from "node:test";
import assert from "node:assert/strict";
import { buildNamed, buildPlan, buildSummary, fitBuild, nothingToKeep } from "../src/builds.ts";

const plan = (extra = {}) => ({ classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "", ...extra });
const build = (extra) => ({ id: "1", name: "Test", plan: plan(extra) });
const person = (key, extra = {}) => ({ key, arts: [], abilities: [], personal: [], budding: null, ...extra });
const cls = (name, extra = {}) => ({ name, gender: null, mastery_art: null, mastery_ability: null, abilities: [], ...extra });
const data = {
  characters: [
    person("hilda", { arts: [{ name: "Smash" }], personal: [{ name: "Advocate" }], budding: { unlock: "Shatter Slash" } }),
    person("raphael", { arts: [{ name: "Smash" }, { name: "Draining Blow" }], personal: [{ name: "Goody Basket" }] }),
  ],
  classes: [
    cls("Brigand", { mastery_ability: "Death Blow" }),
    cls("Pegasus Knight", { gender: "Female", mastery_ability: "Darting Blow", mastery_art: "Triangle Attack" }),
    cls("War Master", { gender: "Male", abilities: ["Quick Riposte"] }),
  ],
};
const who = (key, gender, has = []) => ({ candidate: { key, gender }, character: data.characters.find((c) => c.key === key), has: new Set(has) });
const left = (extra, taker) => fitBuild(build(extra), taker, data, (n) => n.trim()).left;

test("a build leaves supports and notes behind", () => {
  const p = plan({ classes: ["Brigand"], supports: [{ partner: "hilda", rank: "A" }], notes: "Mine" });
  assert.deepEqual(buildPlan(p), plan({ classes: ["Brigand"] }));
  assert.equal(p.notes, "Mine");
  assert.ok(nothingToKeep(plan({ notes: "Mine", supports: p.supports })));
  assert.ok(!nothingToKeep(plan({ battalion: "Infantry" })));
});

test("classes closed to the unit are left out, with what only they teach", () => {
  const all = { classes: ["Brigand", "Pegasus Knight"], abilities: ["Death Blow", "Darting Blow"], arts: ["Triangle Attack"] };
  assert.deepEqual(left(all, who("hilda", "Female")), []);
  const fit = fitBuild(build(all), who("raphael", "Male"), data, (n) => n);
  assert.deepEqual(fit.left, ["Pegasus Knight", "Darting Blow", "Triangle Attack"]);
  assert.deepEqual([fit.plan.classes, fit.plan.abilities, fit.plan.arts], [["Brigand"], ["Death Blow"], []]);
});

test("an art or ability only others learn is left out; a budding talent's counts as the unit's", () => {
  assert.deepEqual(left({ arts: ["Smash", "Draining Blow", "Shatter Slash"], abilities: ["Goody Basket", "Advocate"] }, who("hilda", "Female")), ["Goody Basket", "Draining Blow"]);
  assert.deepEqual(left({ arts: ["Shatter Slash"] }, who("raphael", "Male")), ["Shatter Slash"]);
});

test("what isn't known rules nothing out", () => {
  assert.deepEqual(left({ classes: ["Made Up"], arts: ["Ruined Sky"], abilities: ["Axe Prowess Lv 3"] }, who("hilda", "Female")), []);
  assert.deepEqual(left({ arts: ["Draining Blow"] }, who("nobody", "")), []);
  assert.deepEqual(left({ abilities: ["Darting Blow"] }, who("raphael", "Male", ["Darting Blow"])), [], "already learned");
  assert.deepEqual(fitBuild(build({ arts: ["Draining Blow"] }), who("hilda", "Female"), null, (n) => n).left, []);
});

test("names match whatever their capitals, and the summary counts what is there", () => {
  const shelf = [{ ...build({}), name: "Wyvern Lord" }];
  assert.equal(buildNamed(shelf, " wyvern lord ")?.name, "Wyvern Lord");
  assert.equal(buildNamed(shelf, "  "), undefined);
  assert.deepEqual(buildSummary(plan({ classes: ["Brigand", "Wyvern Lord"], skills: { axe: "A" }, abilities: ["a", "b"], battalion: "Infantry" })),
    { path: "Brigand → Wyvern Lord", rest: "1 skill rank · 2 abilities · Infantry" });
});
