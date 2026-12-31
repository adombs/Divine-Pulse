import test from "node:test";
import assert from "node:assert/strict";
import { planConflicts, readDismissed } from "../src/planConflicts.ts";

const plan = (extra = {}) => ({ classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "", ...extra });
const unit = (name, p, extra = {}) => ({ key: name.toLowerCase(), name, plan: p && plan(p), inventory: [], ...extra });
const s = (partner, rank) => ({ partner, rank });
const look = { charKey: (u) => u.character ?? u.key, nameOf: (k) => k[0].toUpperCase() + k.slice(1), isWeapon: (n) => n.endsWith("Lance") };
const texts = (units) => planConflicts(units, look).map((c) => c.text);
const DEAD = { death: { manual: true } };

test("plans that agree have nothing to settle", () => {
  assert.deepEqual(texts([]), []);
  assert.deepEqual(texts([
    unit("Hilda", { battalion: "Pegasus Co.", equipment: ["Killer Lance", "Vulnerary"], supports: [s("raphael", "A")] }),
    unit("Raphael", { battalion: "Infantry", equipment: ["Vulnerary"], supports: [s("hilda", "A")] }),
    unit("Leonie"),
  ]), []);
});

test("a battalion planned for more than one living unit", () => {
  const p = { battalion: "Pegasus Co." };
  const [c] = planConflicts([unit("Hilda", p), unit("Seteth", p), unit("Leonie", p, DEAD), unit("Ingrid", p, { on_roster: false })], look);
  assert.equal(c.text, "Pegasus Co. is planned for Hilda and Seteth");
  assert.deepEqual(c.units.map((u) => u.name), ["Hilda", "Seteth"]);
  assert.equal(c.kind, "battalion");
});

test("a weapon counts only past the copies the army carries, and items never do", () => {
  const p = { equipment: ["Killer Lance", "Vulnerary"] };
  const carried = (n) => ({ inventory: Array.from({ length: n }, () => ({ name: "Killer Lance" })) });
  assert.deepEqual(texts([unit("Hilda", p), unit("Leonie", p)]), ["Killer Lance is planned for Hilda and Leonie, and the army carries none"]);
  assert.deepEqual(texts([unit("Hilda", p, carried(1)), unit("Leonie", p)]), ["Killer Lance is planned for Hilda and Leonie, and the army carries 1"]);
  assert.deepEqual(texts([unit("Hilda", p, carried(1)), unit("Leonie", p), unit("Raphael", null, carried(1))]), []);
  // The same weapon twice in one plan is one unit's.
  assert.deepEqual(texts([unit("Hilda", { equipment: ["Killer Lance", "Killer Lance"] })]), []);
});

test("a support one side leaves out, and one planned at two ranks, told once", () => {
  assert.deepEqual(texts([
    unit("Hilda", { supports: [s("lorenz", "A"), s("raphael", "A")] }),
    unit("Lorenz", { supports: [s("leonie", "A+")] }),
    unit("Raphael", { supports: [s("hilda", "B")] }),
  ]), ["Hilda plans A with Lorenz, whose plan leaves Hilda out", "Hilda plans A with Raphael, who plans B"]);
});

test("a partner with no supports planned, or not in the run, disagrees with nothing", () => {
  assert.deepEqual(texts([unit("Claude", { supports: [s("flayn", "A"), s("hilda", "B")] }), unit("Hilda", { battalion: "Infantry" })]), []);
});

test("more than one S support around one unit, whoever plans it", () => {
  const own = planConflicts([unit("Adombs3", { supports: [s("marianne", "S"), s("flayn", "S")] }, { character: "byleth" }), unit("Marianne", { supports: [s("byleth", "S")] })], look);
  assert.deepEqual(own.map((c) => c.text), ["An S support is planned between Adombs3 and each of Marianne and Flayn"]);
  assert.deepEqual(own[0].units.map((u) => u.name), ["Adombs3", "Marianne"]);
  assert.deepEqual(texts([unit("Byleth"), unit("Marianne", { supports: [s("byleth", "S")] }), unit("Hilda", { supports: [s("byleth", "S")] })]),
    ["An S support is planned between Byleth and each of Marianne and Hilda"]);
});

test("a support with someone who fell or left, and nothing else about them", () => {
  const plans = (extra) => [unit("Claude", { supports: [s("raphael", "S"), s("hilda", "S")] }), unit("Raphael", { supports: [s("hilda", "A")] }, extra), unit("Hilda")];
  assert.deepEqual(texts(plans(DEAD)), ["Claude plans S with Raphael, who fell"]);
  assert.deepEqual(texts(plans({ on_roster: false })), ["Claude plans S with Raphael, who left the army"]);
});

test("a dismissed one keeps its id while the plans stay, whatever the order, and comes back when they change", () => {
  const p = { battalion: "Pegasus Co." };
  const ids = (units) => planConflicts(units, look).map((c) => c.id);
  const a = unit("Hilda", p), b = unit("Seteth", p);
  assert.deepEqual(ids([a, b]), ids([b, a]));
  assert.notDeepEqual(ids([a, b]), ids([a, b, unit("Leonie", p)]));
  const c = unit("Lorenz", { supports: [s("leonie", "A+")] }), d = unit("Leonie", { supports: [s("lorenz", "A")] });
  assert.deepEqual(ids([c, d]), ids([d, c]));
  assert.equal(ids([c, d]).length, 1);
  assert.deepEqual(readDismissed('["x",3]'), ["x"]);
  assert.deepEqual(readDismissed("{"), []);
  assert.deepEqual(readDismissed(null), []);
});
