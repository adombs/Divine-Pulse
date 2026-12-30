import test from "node:test";
import assert from "node:assert/strict";
import { classTakers, lastLevels } from "../src/classTakers.ts";

const unit = (key, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), class_name: "Commoner", gender: "Female", abilities: [], personal_ability: "", skills: {}, ...extra });
const cls = (name, requirements, extra = {}) => ({ name, gender: null, level: 10, seal: "Intermediate Seal", restriction: "", requirements, requirement_any: false, ...extra });
const levels = (map) => ({ characterKey: (u) => u.key, character: () => undefined, levelOf: (u) => map[u.key] });
const rank = (r) => ({ rank: r, exp: 0 });
const names = (rows) => rows.map((r) => r.unit.key);

const archer = cls("Archer", [{ skill: "bow", rank: "C" }], { level: 10 });
const knight = cls("Knight", [{ skill: "lance", rank: "D" }, { skill: "heavy_armor", rank: "D" }], { level: 10 });

test("ready, one step short and two steps short", () => {
  const units = [
    unit("leonie", { skills: { lance: rank("D"), heavy_armor: rank("D") } }),
    unit("ignatz", { skills: { lance: rank("D") } }),
    unit("hilda", {}),
  ];
  const t = classTakers(units, knight, levels({ leonie: 12, ignatz: 12, hilda: 12 }));
  assert.deepEqual(names(t.ready), ["leonie"]);
  assert.deepEqual(names(t.short), ["ignatz"]);
  assert.deepEqual(t.short[0].missing, [{ skill: "heavy_armor", rank: "D" }]);
  // Two ranks short: left out.
  assert.equal([...t.ready, ...t.short].some((r) => r.unit.key === "hilda"), false);
});

test("the level counts as a step, when it is known", () => {
  const units = [unit("ignatz", { skills: { bow: rank("C") } }), unit("raphael", { skills: { bow: rank("D") } }), unit("lysithea", { skills: { bow: rank("C") } })];
  const t = classTakers(units, archer, levels({ ignatz: 8, raphael: 8 }));
  // Ranks reached, level short: one step.
  assert.deepEqual(names(t.short), ["ignatz"]);
  assert.equal(t.short[0].levelShort, true);
  assert.equal(t.short[0].level, 8);
  // A rank and the level short: two steps.
  assert.equal(names(t.ready).includes("raphael") || names(t.short).includes("raphael"), false);
  // Level unknown (no finished battle): the ranks decide.
  assert.deepEqual(names(t.ready), ["lysithea"]);
});

test("a class that takes any one rank is one step away however many it lists", () => {
  const fighter = cls("Fighter", [{ skill: "axe", rank: "D" }, { skill: "bow", rank: "D" }, { skill: "brawling", rank: "D" }], { requirement_any: true, level: 5 });
  const t = classTakers([unit("annette"), unit("raphael", { skills: { brawling: rank("D") } })], fighter, levels({}));
  assert.deepEqual(names(t.ready), ["raphael"]);
  assert.deepEqual(names(t.short), ["annette"]);
  assert.equal(t.short[0].missing.length, 3);
});

test("in the class, mastered, the wrong gender, fallen or gone", () => {
  const pegasus = cls("Pegasus Knight", [{ skill: "lance", rank: "C" }, { skill: "flying", rank: "C" }], { gender: "Female" });
  const skilled = { skills: { lance: rank("C"), flying: rank("C") } };
  const units = [
    unit("ingrid", { ...skilled, class_name: "Pegasus Knight" }),
    unit("marianne", { ...skilled, class_name: "Monk", mastered_classes: ["Pegasus Knight"] }),
    unit("raphael", { ...skilled, gender: "Male" }),
    unit("leonie", { ...skilled, death: { battle_id: "b", step: 3 } }),
    unit("lysithea", { ...skilled, in_army: false }),
    unit("hilda", skilled),
  ];
  const t = classTakers(units, pegasus, levels({}));
  assert.deepEqual(t.has.map((h) => [h.unit.key, h.mastered]), [["ingrid", false], ["marianne", true]]);
  assert.deepEqual(names(t.ready), ["hilda"]);
  assert.deepEqual(names(t.short), []);
});

test("a unit's level is from its last finished battle", () => {
  const battle = (id, started_at, units, extra = {}) => ({ id, started_at, ended_at: "x", active: false, units, ...extra });
  const map = lastLevels([
    battle("b2", "2026-02", [{ key: "leonie", level: 12 }, { key: "guest", level: 30, guest: true }]),
    battle("b1", "2026-01", [{ key: "leonie", level: 9 }, { key: "ignatz", level: 7 }]),
    battle("b3", "2026-03", [{ key: "leonie", level: 20 }], { ended_at: null, active: true }),
  ]);
  assert.deepEqual([...map.entries()].sort(), [["ignatz", 7], ["leonie", 12]]);
});

test("nobody is ready for a class without an exam", () => {
  const dancer = cls("Dancer", [], { level: null, seal: null });
  const t = classTakers([unit("hilda"), unit("lorenz", { class_name: "Dancer" })], dancer, levels({}));
  assert.deepEqual([names(t.ready), names(t.short), names(t.has)], [[], [], ["lorenz"]]);
});
