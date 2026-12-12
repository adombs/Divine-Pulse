import test from "node:test";
import assert from "node:assert/strict";
import { joinedLine, recruitment, statusLabel } from "../src/recruitment.ts";

const unit = (key) => ({ key, name: key[0].toUpperCase() + key.slice(1) });
const bu = (key, extra = {}) => ({ key, name: key, level: 5, class_name: "Fighter", ...extra });
const battle = (id, day, units, extra = {}) => ({ id, started_at: `2026-01-${String(day).padStart(2, "0")}T10:00:00Z`, ended_at: "x", active: false, units, ...extra });
const name = (b) => ({ title: `Battle ${b.id}` });
const charKey = (u) => u.key;
const ch = (key, house) => ({ key, name: key[0].toUpperCase() + key.slice(1), house });

const characters = [
  ch("byleth", "Church of Seiros"), ch("rhea", "Church of Seiros"),
  ch("edelgard", "Black Eagles"), ch("hubert", "Black Eagles"), ch("petra", "Black Eagles"),
  ch("dimitri", "Blue Lions"), ch("ashe", "Blue Lions"),
  ch("claude", "Golden Deer"), ch("lorenz", "Golden Deer"),
  ch("seteth", "Church of Seiros"), ch("jeritza", "Other"), ch("yuri", "Ashen Wolves"),
];

test("who joined, in the order they first fought for the army", () => {
  const battles = [
    battle("b2", 2, [bu("edelgard"), bu("ashe"), bu("lorenz", { guest: true })]),
    battle("b1", 1, [bu("edelgard"), bu("petra")]),
    battle("b3", 3, [bu("lorenz")], { active: true, ended_at: null }),
  ];
  const r = recruitment([unit("lorenz"), unit("ashe"), unit("petra"), unit("edelgard")], battles, [], "black-eagles", charKey, name);
  assert.deepEqual(r.joined.map((e) => e.unit.key), ["edelgard", "petra", "ashe", "lorenz"]);
  assert.equal(r.joined[2].where, "Battle b2");
  assert.equal(joinedLine(r.joined[2]), "First fought in Battle b2");
  // A guest or a battle still on doesn't count as joining.
  assert.equal(r.joined[3].battle, null);
  assert.equal(joinedLine(r.joined[3]), "Not in a recorded battle yet");
  assert.deepEqual(r.houses, []);
});

test("who is left, by house: a house's run marks what depends on the route", () => {
  const r = recruitment([unit("edelgard")], [], characters, "black-eagles", charKey, name);
  assert.equal(r.house, "Black Eagles");
  assert.deepEqual(r.houses.map((h) => h.house), ["Black Eagles", "Blue Lions", "Golden Deer", "Ashen Wolves", "Church of Seiros", "Other"]);
  const status = Object.fromEntries(r.houses.flatMap((h) => h.people.map((p) => [p.key, p.status])));
  assert.equal(status.edelgard, undefined);
  assert.equal(status.byleth, undefined);
  assert.equal(status.rhea, undefined);
  assert.equal(status.petra, "own-house");
  assert.equal(status.hubert, "depends"); // Crimson Flower only
  assert.equal(status.jeritza, "depends");
  assert.equal(status.seteth, "depends"); // never on Crimson Flower
  assert.equal(status.dimitri, "lost");
  assert.equal(status.ashe, "recruitable");
  assert.equal(statusLabel("depends"), "Depends on route");
});

test("a Part II route settles it", () => {
  const status = (route) => Object.fromEntries(recruitment([], [], characters, route, charKey, name).houses.flatMap((h) => h.people.map((p) => [p.key, p.status])));
  const cf = status("cf");
  assert.equal(cf.hubert, "own-house");
  assert.equal(cf.seteth, "lost");
  assert.equal(cf.claude, "lost");
  const ss = status("ss");
  assert.equal(ss.hubert, "lost");
  assert.equal(ss.seteth, "recruitable");
  // No route known yet: the house leaders depend on it, everyone else is recruitable.
  const none = recruitment([], [], characters, null, charKey, name);
  assert.equal(none.house, null);
  const any = Object.fromEntries(none.houses.flatMap((h) => h.people.map((p) => [p.key, p.status])));
  assert.equal(any.dimitri, "depends");
  assert.equal(any.petra, "recruitable");
});
