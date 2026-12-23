import test from "node:test";
import assert from "node:assert/strict";
import { battleFalls, chronicleScale, chronicleTotals, fallsText, happeningText, MAX_PICTURE_PX, runChronicle } from "../src/components/battle/runChronicle.ts";

const unit = (key, cls, level, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), class_name: cls, start_level: level, level, on_map: true, hp: 20, ...extra });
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
  const c = battle([unit("hilda", "Wyvern Rider", 7, { hp: 0 })], { roster_snapshot: snap(["Fighter", "Brigand"]) });
  const fallen = { key: "hilda", name: "Hilda", death: { battle_id: c.id, by: "Bandit 3", turn: 4 } };
  const manual = { key: "x", name: "X", death: { battle_id: null, by: null, turn: null, manual: true } };
  const entries = runChronicle([a, b, c], [fallen, manual], name);
  assert.deepEqual(kinds(entries[2].before), ["class", "mastered"]);
  assert.deepEqual(entries[2].before[1], { kind: "mastered", name: "Hilda", classes: ["Fighter", "Brigand"] });
  assert.deepEqual(entries[2].during, [{ kind: "fell", name: "Hilda", by: "Bandit 3", turn: 4, lost: true }]);
  const totals = chronicleTotals(entries);
  assert.deepEqual(totals, { battles: 3, seconds: 1800, falls: 1, lost: 1, divinePulses: 0 });
});

test("falls the roster doesn't keep are told too, as coming back; a fall a Divine Pulse undid isn't one", () => {
  n = 0;
  const log = [
    { t: 40, turn: 3, kind: "fell", unit: "byleth", target_id: "e:7" },
    { t: 90, turn: 8, kind: "fell", unit: "marianne", target_id: "e:5" },
    { t: 120, turn: 9, kind: "fell", unit: "leonie", target_id: "e:6" },
  ];
  // The mock battle: two fall and retreat (no one dies in it); Byleth fell too, but a Divine Pulse undid it.
  const mock = battle([
    unit("byleth", "Commoner", 1),
    unit("leonie", "Commoner", 1, { hp: 0 }),
    unit("marianne", "Noble", 1, { hp: 0 }),
    unit("adjutant", "Noble", 1, { on_map: false, adjutant_of: "byleth" }),
    unit("guesty", "Thief", 3, { guest: true, hp: 0 }),
  ], { log, enemy_labels: { 5: "Edelgard", 6: "Dorothea", 7: "Dimitri" } });
  // A Classic death: one unit dies, another leaves the map and lives.
  const classic = battle([unit("leonie", "Fighter", 5, { hp: 0 }), unit("marianne", "Monk", 5, { on_map: false })]);
  const roster = [{ key: "leonie", name: "Leonie", death: { battle_id: classic.id, by: "Bandit 3", turn: 4, t: 200 } }];
  assert.deepEqual(battleFalls(mock, roster), [
    { name: "Marianne", by: "Edelgard", turn: 8, lost: false },
    { name: "Leonie", by: "Dorothea", turn: 9, lost: false },
  ]);
  assert.deepEqual(battleFalls(classic, roster), [
    { name: "Leonie", by: "Bandit 3", turn: 4, lost: true },
    { name: "Marianne", by: null, turn: null, lost: false },
  ]);
  const entries = runChronicle([mock, classic], roster, name);
  assert.deepEqual(chronicleTotals(entries), { battles: 2, seconds: 1200, falls: 4, lost: 1, divinePulses: 0 });
  // A death the battle's record missed is still the roster's.
  const missed = battle([unit("hilda", "Fighter", 5)]);
  assert.deepEqual(battleFalls(missed, [{ key: "hilda", name: "Hilda", death: { battle_id: missed.id, by: null, turn: 2 } }]), [{ name: "Hilda", by: null, turn: 2, lost: true }]);
});

test("falls and losses in a few words", () => {
  assert.equal(fallsText(0, 0), "no one fell");
  assert.equal(fallsText(2, 0), "2 falls, nobody lost for good");
  assert.equal(fallsText(1, 1), "1 fall, 1 lost for good");
  assert.equal(fallsText(3, 1), "3 falls, 1 lost for good");
});

test("happenings read as sentences", () => {
  assert.equal(happeningText({ kind: "army", names: ["A", "B", "C"] }), "The army: A, B and C");
  assert.equal(happeningText({ kind: "joined", names: ["A"] }), "A joined");
  assert.equal(happeningText({ kind: "class", name: "Hilda", from: "Noble", to: "Fighter" }), "Hilda went from Noble to Fighter");
  assert.equal(happeningText({ kind: "mastered", name: "Hilda", classes: ["Fighter", "Brigand"] }), "Hilda mastered Fighter and Brigand");
  assert.equal(happeningText({ kind: "milestone", name: "Hilda", level: 20 }), "Hilda is the first to reach level 20");
  assert.equal(happeningText({ kind: "fell", name: "Hilda", by: "Bandit 3", turn: 4, lost: true }), "Hilda fell on turn 4, to Bandit 3, lost for good");
  assert.equal(happeningText({ kind: "fell", name: "Hilda", by: null, turn: null, lost: false }), "Hilda fell, and came back");
});

test("the picture is saved at twice the size, unless that would be too tall", () => {
  assert.equal(chronicleScale(3000), 2);
  assert.equal(chronicleScale(MAX_PICTURE_PX / 2), 2);
  assert.equal(chronicleScale(MAX_PICTURE_PX / 2 + 1), 1);
});

test("masteries are told against the last time they were read: an unread roster says nothing, a missing unit is remembered", () => {
  n = 0;
  const snap = (hilda, felix) => ({
    hilda: { key: "hilda", name: "Hilda", mastered_classes: hilda },
    ...(felix === undefined ? {} : { felix: { key: "felix", name: "Felix", mastered_classes: felix } }),
  });
  const here = () => [unit("hilda", "Fighter", 5), unit("felix", "Fighter", 5)];
  const entries = runChronicle([
    battle(here(), { roster_snapshot: snap(null, ["Myrmidon"]) }),
    battle(here(), { roster_snapshot: snap(["Fighter", "Brigand"]) }),
    battle(here(), { roster_snapshot: snap(undefined, ["Myrmidon", "Mercenary"]) }),
    battle(here(), { roster_snapshot: snap(["Fighter", "Brigand", "Warrior"], ["Myrmidon", "Mercenary"]) }),
  ], [], name);
  const told = entries.map((e) => e.before.filter((h) => h.kind === "mastered").map((h) => [h.name, h.classes]));
  assert.deepEqual(told, [[], [], [["Felix", ["Mercenary"]]], [["Hilda", ["Warrior"]]]]);
});

test("a unit whose class wasn't read at first joins once, and its class isn't a change", () => {
  n = 0;
  const entries = runChronicle([
    battle([unit("byleth", "Commoner", 1)]),
    battle([unit("byleth", "Commoner", 1), unit("hilda", "", 1)]),
    battle([unit("byleth", "Commoner", 1), unit("hilda", "Noble", 2)]),
    battle([unit("byleth", "Commoner", 1), unit("hilda", "Fighter", 3)]),
  ], [], name);
  assert.deepEqual(entries.slice(1).map((e) => kinds(e.before)), [["joined"], [], ["class"]]);
});
