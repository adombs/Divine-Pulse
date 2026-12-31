import test from "node:test";
import assert from "node:assert/strict";
import { planEndings, withSupport } from "../src/planEndings.ts";

const pair = (a, b, top, notes = []) => ({ a, b, ranks: { B: ["C", "B"], A: ["C", "B", "A"], "A+": ["C", "B", "A", "A+"], S: ["C", "B", "A", "S"] }[top], avail: {}, notes });
const pairs = [
  pair("Byleth (M)", "Ann", "S"), pair("Byleth (F)", "Bea", "S"), pair("Ann", "Bob", "A+"), pair("Ann", "Cy", "A+"),
  pair("Bob", "Cy", "B"), pair("Cy", "Dee", "A", ["Only available on Crimson Flower"]), pair("Bob", "Eve", "A+"),
];
const s = (partner, rank) => ({ partner, rank });
const unit = (name, supports = [], extra = {}) => ({ key: name.toLowerCase(), name, plan: { classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports, notes: "" }, ...extra });
const look = { charKey: (u) => u.key, nameOf: (k) => k[0].toUpperCase() + k.slice(1), pairs, byleth: "M", routes: ["vw"] };
const run = (units, over = {}) => planEndings(units, { ...look, ...over });
const ids = (list) => list.map((p) => `${p.a.name}+${p.b.name} ${p.rank}`);

test("a pair is planned to its ending at S with Byleth and A or A+ between two others, told once", () => {
  const e = run([unit("Byleth", [s("ann", "S")]), unit("Ann", [s("byleth", "S")]), unit("Bob", [s("cy", "B")]), unit("Cy")]);
  assert.deepEqual(ids(e.planned), ["Byleth+Ann S"]);
  assert.deepEqual(e.planned[0].twice, []);
  assert.deepEqual(e.could, []); // Bob and Cy stop at B: no ending to go on to
  for (const rank of ["A", "A+"]) assert.deepEqual(ids(run([unit("Ann", [s("bob", rank)]), unit("Bob")]).planned), ["Ann+Bob A"]);
});

test("someone planned into two endings is named on both", () => {
  const e = run([unit("Byleth", [s("ann", "S")]), unit("Ann", [s("bob", "A+")]), unit("Bob")]);
  assert.deepEqual(e.planned.map((p) => p.twice.map((s) => s.name)), [["Ann"], ["Ann"]]);
});

test("a pair planned one rank short of its ending is listed with it; lower ranks are left alone", () => {
  const e = run([unit("Byleth", [s("ann", "A")]), unit("Ann", [s("bob", "B"), s("cy", "C")]), unit("Bob"), unit("Cy")]);
  assert.deepEqual(ids(e.could), ["Byleth+Ann S", "Ann+Bob A"]);
  assert.deepEqual(e.could.map((p) => p.now), ["A", "B"]);
  assert.deepEqual(e.planned, []);
});

test("those without an ending get the partners they could still have, the free ones first", () => {
  const e = run([unit("Byleth", [s("ann", "S")]), unit("Ann"), unit("Bob"), unit("Cy"), unit("Dee")]);
  const of = (name) => e.none.find((n) => n.unit.name === name)?.partners.map((p) => [p.unit.name, p.rank, p.taken]);
  assert.equal(of("Ann"), undefined);
  assert.deepEqual(of("Bob"), [["Ann", "A", true]]); // Cy stops at B, Eve isn't in the army
  assert.deepEqual(of("Dee"), []); // her only ending is on another route
  assert.deepEqual(run([unit("Cy"), unit("Dee")], { routes: ["cf"] }).none[1].partners.map((p) => p.unit.name), ["Cy"]);
});

test("the fallen and those who left count for nothing; someone still to join can be planned", () => {
  const dead = { death: { manual: true } };
  const e = run([unit("Ann", [s("bob", "A+"), s("cy", "A+")]), unit("Bob", [s("ann", "A+")], dead), unit("Cy", [], { on_roster: false })]);
  assert.deepEqual(e.planned, []);
  assert.deepEqual(e.none.map((n) => [n.unit.name, n.partners.length]), [["Ann", 0]]);
  const later = run([unit("Bob", [s("eve", "A+")])]);
  assert.deepEqual([later.planned[0].b.name, later.planned[0].b.unit], ["Eve", null]);
});

test("a planned pair the run's route rules out says so", () => {
  assert.equal(run([unit("Cy", [s("dee", "A+")]), unit("Dee")]).planned[0].offRoute, true);
});

test("planning a pair changes its rank in place, or adds it last", () => {
  const plan = { supports: [s("bob", "A"), s("cy", "B")] };
  assert.deepEqual(withSupport(plan, "bob", "A+").supports, [s("bob", "A+"), s("cy", "B")]);
  assert.deepEqual(withSupport(plan, "dee", "A+").supports, [s("bob", "A"), s("cy", "B"), s("dee", "A+")]);
  assert.deepEqual(plan.supports, [s("bob", "A"), s("cy", "B")]);
});
