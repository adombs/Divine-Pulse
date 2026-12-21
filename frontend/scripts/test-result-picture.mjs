import test from "node:test";
import assert from "node:assert/strict";
import { fallsText, MAX_AWARDS, MAX_NAME, MAX_TITLE, pictureBlocker, pictureFacts, pictureFilename, shorten } from "../src/components/battle/resultPicture.ts";

const unit = (name) => ({ key: name.toLowerCase(), name });
const battle = (extra = {}) => ({
  started_at: "2026-12-21T19:00:00Z",
  ended_at: "2026-12-21T19:20:00Z",
  active: false,
  turn: 7,
  enemies_defeated: 24,
  divine_pulses: 2,
  units: ["Byleth", "Felix", "Ashe", "Mercedes"].map(unit),
  ...extra,
});
const award = (key, title, name, value) => ({ key, title, name, value: String(value) });
const AWARDS = [
  award("mvp", "MVP", "Felix", 9),
  award("carry", "Carried the Team", "Felix", 41),
  award("hit", "Heaviest Blow", "Byleth", 38),
  award("medic", "Field Medic", "Mercedes", 60),
  award("walker", "Marathon", "Ashe", 31),
  award("first", "First Blood", "Ashe", "T1"),
];
const facts = (extra = {}) => pictureFacts({ battle: battle(), title: "Battle of the Eagle and Lion", kind: "Main Story", place: "Gronder Field", run: "Maddening Blue Lions", seconds: 1325, awards: AWARDS, fallen: [], ...extra });

test("the key numbers in the card's order", () => {
  assert.deepEqual(facts().stats, [
    { label: "Turns", value: "7" },
    { label: "Time", value: "22:05" },
    { label: "Killed", value: "24" },
    { label: "Units", value: "4" },
    { label: "Divine Pulses", value: "2" },
  ]);
});

test("numbers that weren't read are left out, and one of a thing is singular", () => {
  const f = facts({ battle: battle({ turn: 1, enemies_defeated: null, divine_pulses: 1, units: [unit("Byleth")] }) });
  assert.deepEqual(f.stats.map((s) => s.label), ["Turn", "Time", "Unit", "Divine Pulse"]);
  assert.deepEqual(facts({ battle: battle({ turn: null }) }).stats.map((s) => s.label), ["Time", "Killed", "Units", "Divine Pulses"]);
});

test("the MVP on its own, then the next awards in order, at most MAX_AWARDS", () => {
  const f = facts();
  assert.equal(f.mvp?.name, "Felix");
  assert.equal(f.awards.length, MAX_AWARDS);
  assert.deepEqual(f.awards.map((a) => a.key), ["carry", "hit", "medic", "walker"]);
});

test("no MVP: no MVP line, the other awards still shown", () => {
  const f = facts({ awards: AWARDS.filter((a) => a.key !== "mvp") });
  assert.equal(f.mvp, null);
  assert.equal(f.awards[0].key, "carry");
  assert.deepEqual(facts({ awards: [] }).awards, []);
});

test("who fell: no one, one, a list, and more than fit", () => {
  assert.equal(fallsText([]), "No one fell");
  assert.equal(fallsText(["Ashe"]), "Ashe fell");
  assert.equal(fallsText(["Ashe", "Leonie"]), "Ashe and Leonie fell");
  assert.equal(fallsText(["A", "B", "C", "D", "E"]), "A, B, C, D and E fell");
  assert.equal(fallsText(["A", "B", "C", "D", "E", "F", "G"]), "A, B, C, D and 3 more fell");
  assert.equal(facts({ fallen: ["Ashe"] }).fallen, 1);
});

test("long names and titles are cut so they can't push the card apart", () => {
  const long = "Hilda Valentine Goneril the Very Long Named";
  const f = facts({ title: "A".repeat(80), awards: [award("mvp", "MVP", long, 1)], fallen: [long] });
  assert.equal(f.title.length, MAX_TITLE);
  assert.ok(f.title.endsWith("…"));
  assert.equal(f.mvp.name.length, MAX_NAME);
  assert.ok(f.falls.startsWith(shorten(long, MAX_NAME)));
  assert.equal(shorten("  Felix  ", 10), "Felix");
});

test("where: kind and place, either, or neither", () => {
  assert.equal(facts().where, "Main Story · Gronder Field");
  assert.equal(facts({ place: null }).where, "Main Story");
  assert.equal(facts({ kind: null, place: null }).where, "");
});

test("file name and when the picture can be made", () => {
  assert.equal(pictureFilename("Chapter 3", "Maddening"), "Maddening - Chapter 3.png");
  assert.equal(pictureFilename("Chapter 3", ""), "Chapter 3.png");
  assert.equal(pictureBlocker({ active: false, ended_at: "2026-12-21T19:20:00Z" }), null);
  assert.ok(pictureBlocker({ active: true, ended_at: null }));
  assert.ok(pictureBlocker({ active: false, ended_at: null }));
});
