import test from "node:test";
import assert from "node:assert/strict";
import { fallenLine, fallenList } from "../src/fallen.ts";

const death = (battle_id, extra = {}) => ({ battle_id, battle_name: "Map", scenario: 1, turn: null, step: null, t: null, by: null, manual: false, at: "", ...extra });
const unit = (key, d = null) => ({ key, name: key[0].toUpperCase() + key.slice(1), death: d });
const bu = (key, level = 5, cls = "Fighter", extra = {}) => ({ key, name: key, level, class_name: cls, ...extra });
const battle = (id, day, units, extra = {}) => ({ id, started_at: `2026-01-${String(day).padStart(2, "0")}T10:00:00Z`, ended_at: "x", active: false, units, ...extra });
const name = (b) => ({ title: `Battle ${b.id}` });

const battles = [
  battle("b1", 1, [bu("hilda", 3), bu("raph", 4)]),
  battle("b2", 2, [bu("hilda", 6, "Fighter"), bu("raph", 6), bu("leonie", 5, "Soldier")]),
  battle("b3", 3, [bu("raph", 8), bu("leonie", 7, "Cavalier"), bu("guest", 9, "Knight", { guest: true })]),
];

test("in the order they fell, with the level and class then, and the battles before", () => {
  const units = [
    unit("leonie", death("b3", { turn: 2, by: "Archer 4" })),
    unit("hilda", death("b2", { turn: 7 })),
    unit("raph", death("b3", { turn: 1 })),
    unit("alive"),
  ];
  const list = fallenList(units, battles, name);
  assert.deepEqual(list.map((e) => e.unit.key), ["hilda", "raph", "leonie"]);
  const [hilda, , leonie] = list;
  assert.equal(hilda.where, "Battle b2");
  assert.equal(hilda.level, 6);
  assert.equal(hilda.battlesBefore, 1);
  assert.equal(leonie.className, "Cavalier");
  assert.equal(leonie.battlesBefore, 1);
  assert.equal(fallenLine(leonie), "Battle b3, turn 2, to Archer 4");
  assert.equal(fallenLine(hilda), "Battle b2, turn 7");
});

test("deaths outside a recorded battle come last, with what is known", () => {
  const units = [unit("raph", death(null, { manual: true, battle_name: "" })), unit("hilda", death("gone", { battle_name: "Old map" })), unit("leonie", death("b2"))];
  const list = fallenList(units, battles, name);
  assert.deepEqual(list.map((e) => e.unit.key), ["leonie", "hilda", "raph"]);
  assert.equal(list[1].battle, null);
  assert.equal(fallenLine(list[1]), "Old map");
  assert.equal(list[1].battlesBefore, 2);
  assert.equal(fallenLine(list[2]), "Marked as fallen");
  assert.equal(list[2].level, null);
  assert.equal(fallenLine({ battle: null, where: "", manual: false }), "Fell outside a recorded battle");
});
