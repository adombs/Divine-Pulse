import test from "node:test";
import assert from "node:assert/strict";
import { canLead } from "../src/reference/battalionAuthority.ts";
import { carriersByName, leadersByBattalion, learnersByName, nextLearned, unitLearned } from "../src/archiveRun.ts";

const unit = (key, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), personal_ability: "", abilities: [], learned_abilities: [], combat_arts: [], learned_arts: [], inventory: [], skills: {}, ...extra });
const rank = (r) => ({ rank: r, exp: 0 });
const tidy = (s) => s.replace(/\s*LV\s*(\d)/i, " Lv $1");

test("what a unit has: arts equipped or learned, abilities tidied, spells carried", () => {
  const u = unit("lysithea", {
    combat_arts: ["Swap"], learned_arts: ["Swap", "Hexblade"],
    personal_ability: "Mastermind", abilities: ["Reason Lv 2"], learned_abilities: ["Fiendish Blow LV 1"],
    inventory: [{ name: "Thunder", kind: "spell" }, { name: "Vulnerary", kind: "item" }],
  });
  assert.deepEqual([...unitLearned(u, "art")].sort(), ["Hexblade", "Swap"]);
  assert.deepEqual([...unitLearned(u, "ability", tidy)].sort(), ["Fiendish Blow Lv 1", "Mastermind", "Reason Lv 2"]);
  assert.deepEqual([...unitLearned(u, "spell")], ["Thunder"]);
});

test("who in the run has each: living units whose lists were read", () => {
  const units = [
    unit("leonie", { combat_arts: ["Swap"] }),
    unit("hilda", { learned_arts: ["Swap"] }),
    unit("raphael", { learned_arts: ["Swap"], death: { battle_id: "b", step: 1 } }),
    unit("old", { combat_arts: ["Swap"], learned_arts: undefined }),
  ];
  assert.deepEqual(learnersByName(units, "art").get("Swap").map((u) => u.key), ["hilda", "leonie"]);
  assert.equal(learnersByName(units, "art").has("Hexblade"), false);
});

test("the next one to learn: not had, rank not reached, lowest rank first", () => {
  const arts = [
    { name: "Grounder", rank: "D", skill: "sword" },
    { name: "Hexblade", rank: "C", skill: "sword" },
    { name: "Tempest Lance", rank: "B", skill: "lance" },
    { name: "Mastery art", rank: "" },
  ];
  // Grounder had, Sword D+ now: Hexblade at C is next.
  assert.deepEqual(nextLearned(arts, new Set(["Grounder"]), { sword: rank("D+"), lance: rank("C") }), { name: "Hexblade", skill: "sword", rank: "C", now: "D+" });
  // Sword C reached but not yet listed as learned (read before the level-up): skip it, Tempest Lance is next.
  assert.equal(nextLearned(arts, new Set(["Grounder"]), { sword: rank("C"), lance: rank("C") }).name, "Tempest Lance");
  // A rank never trained reads as none.
  assert.deepEqual(nextLearned(arts, new Set(), {}), { name: "Grounder", skill: "sword", rank: "D", now: null });
  // Everything learned or reached: nothing next.
  assert.equal(nextLearned(arts, new Set(["Grounder", "Hexblade", "Tempest Lance"]), {}), null);
});

test("a spell list takes its school's skill", () => {
  const reason = [{ name: "Fire", rank: "E" }, { name: "Thunder", rank: "D" }, { name: "Miasma Δ", rank: "C" }];
  assert.deepEqual(nextLearned(reason, new Set(["Fire"]), { reason: rank("E+") }, undefined, "reason"), { name: "Thunder", skill: "reason", rank: "D", now: "E+" });
});

test("someone who left the army alive is not counted: the Roster doesn't show them", () => {
  const has = { learned_arts: ["Swap"], battalion: "Knights", skills: { authority: rank("C") }, inventory: [{ name: "Vulnerary", kind: "item", uses: 3, full: 3 }] };
  const units = [unit("hilda", has), unit("leonie", { ...has, in_army: false, on_roster: false })];
  const only = (list) => assert.deepEqual(list.map((u) => u.key), ["hilda"]);
  only(learnersByName(units, "art").get("Swap"));
  only(leadersByBattalion(units).get("Knights"));
  only(carriersByName(units).get("Vulnerary").map((c) => c.unit));
  only(canLead(units, "D"));
});
