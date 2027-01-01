import test from "node:test";
import assert from "node:assert/strict";
import { buildAsText, freeBuildName, readBuildText } from "../src/buildText.ts";
import { buildsAsText } from "../src/plannedBuild.ts";

const labels = { sword: "Sword", axe: "Axe", heavy_armor: "Heavy Armor", flying: "Flying" };
const plan = (extra = {}) => ({ classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "", ...extra });
const named = (...names) => names.map((name) => ({ name }));
const data = {
  classes: named("Brigand", "Wyvern Lord"), abilities: named("Death Blow", "Axe Prowess Lv 3", "Hit +20"), combat_arts: named("Smash", "Helm Splitter"),
  items: named("Killer Axe", "Vulnerary", "Hunter's Bow"), magic: named("Fire"), battalions: named("Seiros Pegasus Co."),
};
const read = (text, d = data) => readBuildText(text, d, labels, (n) => n.trim());
const full = plan({ classes: ["Brigand", "Wyvern Lord"], skills: { axe: "A+", heavy_armor: "C" }, abilities: ["Death Blow", "Hit +20"], arts: ["Smash"], equipment: ["Killer Axe", "Fire"], battalion: "Seiros Pegasus Co." });

test("a build copied as text reads back the same", () => {
  const text = buildAsText({ name: "Flier: late game", plan: full }, labels);
  assert.match(text, /^Flier: late game\nClass path: Brigand → Wyvern Lord\nSkills: Axe A\+, Heavy Armor C\n/);
  assert.deepEqual(read(text), [{ name: "Flier: late game", plan: full, left: [] }]);
  assert.deepEqual(read(text.replaceAll("\n", "\r\n")), read(text));
});

test("a team's planned builds from Export Team read back, plain and Markdown, without ticks, supports or notes", () => {
  const line = (name, have = false) => ({ name, have });
  const unit = (name) => ({
    key: name, name, className: "Brigand", classes: [line("Brigand", true), line("Wyvern Lord")], skills: [{ skill: "axe", name: "Axe", rank: "A+", now: "B", have: true }],
    abilities: [line("Hit +20", true)], arts: [], equipment: [line("Hunter's Bow")], battalion: line("Seiros Pegasus Co.", true), supports: [{ name: "Hilda", rank: "A" }], notes: "Skills: none", reached: 3, total: 6,
  });
  for (const format of ["plain", "markdown"]) {
    const builds = read(buildsAsText({ run: "My run" }, [unit("Petra"), unit("Leonie")], format));
    assert.equal(builds.length, 2, format);
    assert.match(builds[1].name, /^Leonie/);
    for (const b of builds) {
      assert.deepEqual(b.left, [], format);
      assert.deepEqual(b.plan, plan({ classes: ["Brigand", "Wyvern Lord"], skills: { axe: "A+" }, abilities: ["Hit +20"], equipment: ["Hunter's Bow"], battalion: "Seiros Pegasus Co." }), format);
    }
  }
});

test("hand-written lines: other capitals and arrows, and what the game doesn't have is told", () => {
  const [b] = read("class: brigand > WYVERN LORD\nskills: axe s, magic A, sword Z\nEquipment: hunter’s bow, Excalibar\nCombat arts: Smash, smash");
  assert.equal(b.name, "Pasted build");
  assert.deepEqual(b.plan, plan({ classes: ["Brigand", "Wyvern Lord"], skills: { axe: "S" }, equipment: ["Hunter's Bow"], arts: ["Smash"] }));
  assert.deepEqual(b.left, ["magic A", "sword Z", "Excalibar"]);
});

test("more than a plan has room for is left out; without game files names stay as written", () => {
  const [b] = read("Big\nCombat Arts: a, b, c, d", null);
  assert.deepEqual([b.plan.arts, b.left], [["a", "b", "c"], ["d"]]);
});

test("text without a build has none", () => {
  for (const text of ["", "hello", "constructor: x", "Supports: Hilda A", "Equipment: Nothing known"]) assert.deepEqual(read(text), [], text);
});

test("a taken name gets a number and stays within its length", () => {
  assert.equal(freeBuildName("Flier", ["flier", "Flier 2"]), "Flier 3");
  assert.equal(freeBuildName("Flier", []), "Flier");
  assert.equal(freeBuildName("x".repeat(60), ["x".repeat(60)]).length, 60);
});
