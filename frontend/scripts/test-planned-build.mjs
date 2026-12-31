import assert from "node:assert/strict";
import test from "node:test";
import { buildProgress, buildsAsText, plannedBuild } from "../src/plannedBuild.ts";

const unit = {
  key: "u1", name: "Unit*One", class_name: "Second Class", mastered_classes: ["First Class"],
  skills: { sword: { rank: "A" }, authority: { rank: "D+" } }, personal_ability: "Own Way", abilities: ["Learned~"], learned_abilities: [],
  combat_arts: ["Art A"], learned_arts: [], inventory: [{ name: "Old Sword", kind: "weapon" }], accessory: "Ring", battalion: "Company",
};
const plan = {
  classes: ["First Class", "Second Class", "Third Class"], skills: { authority: "B", sword: "A" }, abilities: ["Learned", "New Skill"], arts: ["Art A", "Art B"],
  equipment: ["Ring", "New Sword"], battalion: "Company", supports: [{ partner: "other", rank: "A+" }], notes: "Bench until\nchapter 9 with @[Iron Sword](weapon:iron)",
};
const look = (over = {}) => ({ nameOf: (k) => ({ other: "Other" })[k] ?? k, tidy: (n) => n.replace("~", ""), skillLabels: { sword: "Sword", authority: "Authority" }, notes: false, ...over });
const names = (lines) => lines.map((l) => (l.have ? `+${l.name}` : l.name));

test("what the unit has is marked: classes it is in or mastered, ranks reached, what it learned and carries", () => {
  const b = plannedBuild({ ...unit, plan }, look());
  assert.deepEqual(names(b.classes), ["+First Class", "+Second Class", "Third Class"]);
  assert.deepEqual(b.skills.map((s) => [s.name, s.now, s.rank, s.have]), [["Sword", "A", "A", true], ["Authority", "D+", "B", false]]);
  assert.deepEqual(names(b.abilities), ["+Learned", "New Skill"]);
  assert.deepEqual(names(b.arts), ["+Art A", "Art B"]);
  assert.deepEqual(names(b.equipment), ["+Ring", "New Sword"]);
  assert.deepEqual(b.battalion, { name: "Company", have: true });
  assert.deepEqual(b.supports, [{ name: "Other", rank: "A+" }]);
  assert.equal(buildProgress(b), "7 of 12");
});

test("notes are left out unless asked for, with their links as names", () => {
  assert.equal(plannedBuild({ ...unit, plan }, look()).notes, "");
  assert.equal(plannedBuild({ ...unit, plan }, look({ notes: true })).notes, "Bench until\nchapter 9 with Iron Sword");
});

test("a unit with no plan, an empty one or only notes nobody asked for has no build", () => {
  const none = { classes: [], skills: {}, abilities: [], arts: [], equipment: [], battalion: "", supports: [], notes: "" };
  assert.equal(plannedBuild(unit, look()), null);
  assert.equal(plannedBuild({ ...unit, plan: none }, look()), null);
  assert.equal(plannedBuild({ ...unit, plan: { ...none, notes: "x" } }, look()), null);
  assert.equal(plannedBuild({ ...unit, plan: { ...none, notes: "x" } }, look({ notes: true })).notes, "x");
  // A plan saved before supports were kept has none.
  const { supports, ...old } = none;
  assert.deepEqual(plannedBuild({ ...unit, plan: { ...old, battalion: "Other Company" } }, look()).supports, []);
});

test("plain text: a line per part, a tick on what the unit has", () => {
  const text = buildsAsText({ run: "My Run", tags: ["Hard"] }, [plannedBuild({ ...unit, plan }, look())], "text");
  assert.equal(text, [
    "My Run: planned builds", "Hard", "✓ has it already", "", "Unit*One · Second Class · 7 of 12",
    "Class path: First Class ✓ → Second Class ✓ → Third Class", "Skills: Sword A ✓, Authority B", "Abilities: Learned ✓, New Skill",
    "Combat Arts: Art A ✓, Art B", "Equipment: Ring ✓, New Sword", "Battalion: Company ✓", "Supports: Other A+", "",
  ].join("\n"));
});

test("Markdown: names escaped, notes kept on one line, and no table", () => {
  const text = buildsAsText({ run: "My Run" }, [plannedBuild({ ...unit, plan }, look({ notes: true }))], "markdown");
  assert.match(text, /^## My Run: planned builds\n✓ has it already\n\n### Unit\\\*One: Second Class \(7 of 12\)\n- \*\*Class path:\*\* First Class ✓ → /);
  assert.match(text, /- \*\*Notes:\*\* Bench until \/ chapter 9 with Iron Sword\n$/);
  assert.ok(!text.includes("|"));
});
