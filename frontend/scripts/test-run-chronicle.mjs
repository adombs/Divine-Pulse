import test from "node:test";
import assert from "node:assert/strict";
import { chronicleScale, chronicleTotals, happeningText, MAX_PICTURE_PX, runChronicle } from "../src/components/battle/runChronicle.ts";

const unit = (key, cls, level, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), class_name: cls, start_level: level, level, ...extra });
let n = 0;
const battle = (units, extra = {}) => {
  n += 1;
  const day = String(n).padStart(2, "0");
  return { id: `b${n}`, started_at: `2026-01-${day}T10:00:00Z`, ended_at: `2026-01-${day}T10:30:00Z`, active: false, seconds: 600, divine_pulses: 0, units, ...extra };
};
const name = (b) => ({ title: `Battle ${b.id}` });
const kinds = (list) => list.map((h) => h.kind);

test("battles in the order fought, with the army, who joined and class changes", () => {
  n = 0;
  const first = battle([unit("byleth", "Commoner", 1), unit("hilda", "Noble", 1), unit("guesty", "Thief", 3, { guest: true })]);
  const second = battle([unit("byleth", "Commoner", 3), unit("hilda", "Fighter", 3), unit("lysithea", "Noble", 2)]);
  const live = battle([unit("byleth", "Commoner", 3)], { active: true, ended_at: null });
  const entries = runChronicle([second, live, first], [], name);
  assert.deepEqual(entries.map((e) => e.title), ["Battle b1", "Battle b2"]);
  assert.deepEqual(entries[0].before, [{ kind: "army", names: ["Byleth", "Hilda"] }]);
  assert.deepEqual(entries[1].before, [{ kind: "joined", names: ["Lysithea"] }, { kind: "class", name: "Hilda", from: "Noble", to: "Fighter" }]);
});

test("a unit who sits a battle out keeps the class it had last", () => {
  n = 0;
  const a = battle([unit("byleth", "Commoner", 1), unit("hilda", "Noble", 1)]);
  const b = battle([unit("byleth", "Commoner", 2)]);
  const c = battle([unit("byleth", "Commoner", 3), unit("hilda", "Fighter", 2)]);
  const entries = runChronicle([a, b, c], [], name);
  assert.deepEqual(entries[1].before, []);
  assert.deepEqual(entries[2].before, [{ kind: "class", name: "Hilda", from: "Noble", to: "Fighter" }]);
});

test("the first to reach each tenth level, counted from where the army started", () => {
  n = 0;
  const a = battle([unit("byleth", "Commoner", 12, { level: 12 }), unit("hilda", "Noble", 5, { level: 9 })]);
  const b = battle([unit("byleth", "Commoner", 12, { level: 19 }), unit("hilda", "Noble", 9, { level: 21 })]);
  const c = battle([unit("byleth", "Commoner", 19, { level: 33 })]);
  const entries = runChronicle([a, b, c], [], name);
  assert.deepEqual(entries[0].during, []);
  assert.deepEqual(entries[1].during, [{ kind: "milestone", name: "Hilda", level: 20 }]);
  assert.deepEqual(entries[2].during, [{ kind: "milestone", name: "Byleth", level: 30 }]);
});

test("who fell, where and to whom; masteries from the roster before each battle", () => {
  n = 0;
  const snap = (mastered) => ({ hilda: { key: "hilda", name: "Hilda", mastered_classes: mastered } });
  const a = battle([unit("hilda", "Fighter", 5)], { roster_snapshot: snap([]) });
  const b = battle([unit("hilda", "Fighter", 6)]);
  const c = battle([unit("hilda", "Wyvern Rider", 7)], { roster_snapshot: snap(["Fighter", "Brigand"]) });
  const fallen = { key: "hilda", name: "Hilda", death: { battle_id: c.id, by: "Bandit 3", turn: 4 } };
  const manual = { key: "x", name: "X", death: { battle_id: null, by: null, turn: null, manual: true } };
  const entries = runChronicle([a, b, c], [fallen, manual], name);
  assert.deepEqual(kinds(entries[2].before), ["class", "mastered"]);
  assert.deepEqual(entries[2].before[1], { kind: "mastered", name: "Hilda", classes: ["Fighter", "Brigand"] });
  assert.deepEqual(entries[2].during, [{ kind: "fell", name: "Hilda", by: "Bandit 3", turn: 4 }]);
  const totals = chronicleTotals(entries);
  assert.deepEqual(totals, { battles: 3, seconds: 1800, fallen: 1, divinePulses: 0 });
});

test("happenings read as sentences", () => {
  assert.equal(happeningText({ kind: "army", names: ["A", "B", "C"] }), "The army: A, B and C");
  assert.equal(happeningText({ kind: "joined", names: ["A"] }), "A joined");
  assert.equal(happeningText({ kind: "class", name: "Hilda", from: "Noble", to: "Fighter" }), "Hilda went from Noble to Fighter");
  assert.equal(happeningText({ kind: "mastered", name: "Hilda", classes: ["Fighter", "Brigand"] }), "Hilda mastered Fighter and Brigand");
  assert.equal(happeningText({ kind: "milestone", name: "Hilda", level: 20 }), "Hilda is the first to reach level 20");
  assert.equal(happeningText({ kind: "fell", name: "Hilda", by: "Bandit 3", turn: 4 }), "Hilda fell on turn 4, to Bandit 3");
  assert.equal(happeningText({ kind: "fell", name: "Hilda", by: null, turn: null }), "Hilda fell");
});

test("the picture is saved at twice the size, unless that would be too tall", () => {
  assert.equal(chronicleScale(3000), 2);
  assert.equal(chronicleScale(MAX_PICTURE_PX / 2), 2);
  assert.equal(chronicleScale(MAX_PICTURE_PX / 2 + 1), 1);
});
