import assert from "node:assert/strict";
import { classNeeds, closestToDone, examNow, learnedAbilities, learnedArts, skillReached, skillTargets, teamPlanRow, battalionReady } from "../src/planProgress.ts";

const unit = (extra = {}) => ({
  key: "u1", name: "Test", class_name: "Noble", gender: "Female", abilities: [], personal_ability: "", skills: {}, ...extra,
});
const plan = (extra = {}) => ({ classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports: [], notes: "", ...extra });
const cls = (name, requirements, extra = {}) => ({ name, gender: null, level: 10, seal: "Intermediate Seal", requirements, requirement_any: false, ...extra });
const tidy = (s) => s.trim();

// A skill rank is reached at or above the target; no rank reaches nothing.
assert.equal(skillReached({ sword: { rank: "C", exp: 0 } }, "sword", "D+"), true);
assert.equal(skillReached({ sword: { rank: "D", exp: 0 } }, "sword", "C"), false);
assert.equal(skillReached(undefined, "sword", "E"), false);

// A class needs every skill rank, or any one of them.
const knight = cls("Knight", [{ skill: "lance", rank: "D" }, { skill: "heavy_armor", rank: "D" }]);
let needs = classNeeds(unit({ skills: { lance: { rank: "D", exp: 0 } } }), knight);
assert.equal(needs.ready, false);
assert.deepEqual(needs.missing, [{ skill: "heavy_armor", rank: "D" }]);
assert.equal(classNeeds(unit({ skills: { lance: { rank: "D" }, heavy_armor: { rank: "C" } } }), knight).ready, true);
const fighter = cls("Fighter", [{ skill: "axe", rank: "E" }, { skill: "brawling", rank: "E" }], { requirement_any: true });
assert.equal(classNeeds(unit({ skills: { axe: { rank: "E" } } }), fighter).ready, true);
assert.equal(classNeeds(unit(), fighter).ready, false);
assert.equal(classNeeds(unit(), fighter).missing.length, 2);

// Skill targets count what is reached.
const targets = skillTargets(unit({ skills: { sword: { rank: "B" } } }), plan({ skills: { sword: "B", lance: "C" } }));
assert.deepEqual(targets, { reached: 1, total: 2, left: ["lance"] });

// Learned arts and abilities, whether equipped or learned.
assert.deepEqual([...learnedArts(unit({ combat_arts: ["A"], learned_arts: ["B"] }))].sort(), ["A", "B"]);
assert.ok(learnedAbilities(unit({ abilities: [" X "], learned_abilities: ["Y"], personal_ability: "P" }), tidy).has("X"));

// A row: the next class skips the current and mastered ones, and counts what is left.
const classes = [knight, cls("Noble", []), cls("Brigand", [{ skill: "axe", rank: "D" }], { gender: "Male" })];
const row = teamPlanRow(
  unit({ mastered_classes: ["Commoner"], skills: { lance: { rank: "D" } }, combat_arts: ["Smite"] }),
  plan({ classes: ["Noble", "Commoner", "Knight"], skills: { lance: "D" }, arts: ["Smite", "Hexlock"], abilities: ["Tomebreaker"] }),
  "ferdinand", undefined, classes, tidy,
);
assert.equal(row.nextClass, "Knight");
assert.equal(row.needs.ready, false);
assert.deepEqual(row.skills, { reached: 1, total: 1, left: [] });
assert.deepEqual(row.arts, { reached: 1, total: 2 });
assert.deepEqual(row.abilities, { reached: 0, total: 1 });
assert.equal(row.left, 1 + 0 + 1 + 1); // heavy armor, no skill left, one art, one ability

// A class the unit can never take is flagged, and a plan with no class left needs none.
const never = teamPlanRow(unit(), plan({ classes: ["Brigand"] }), "ferdinand", undefined, classes, tidy);
assert.equal(never.possible, false);
assert.equal(never.left, 1);
const finished = teamPlanRow(unit(), plan({ classes: ["Noble"] }), "ferdinand", undefined, classes, tidy);
assert.equal(finished.nextClass, null);
assert.equal(finished.left, 0);

// Without the game's class data, the class's needs aren't known.
assert.equal(teamPlanRow(unit(), plan({ classes: ["Knight"] }), null, undefined, [], tidy).cls, null);

// Closest to done: fewest left first, the finished last, ties in the order given.
const order = closestToDone([{ id: "a", left: 3 }, { id: "b", left: 0 }, { id: "c", left: 1 }, { id: "d", left: 3 }]);
assert.deepEqual(order.map((r) => r.id), ["c", "a", "d", "b"]);

// The Supports page's planned pairs (plannedSupports.ts).
const { pairId, plannedPairs, plannedTitle } = await import("../src/plannedSupports.ts");
const withPlan = (key, name, supports) => ({ key, name, plan: { classes: [], skills: {}, arts: [], abilities: [], equipment: [], battalion: "", supports, notes: "" } });

// Planned support pairs, merged from both sides with the higher rank.
{
  const units = [
    withPlan("hilda", "Hilda", [{ partner: "marianne", rank: "A" }, { partner: "byleth", rank: "S" }]),
    withPlan("marianne", "Marianne", [{ partner: "hilda", rank: "A+" }]),
    withPlan("claude", "Claude", [{ partner: "claude", rank: "A" }]), // themselves: ignored
    { key: "lorenz", name: "Lorenz" }, // no plan
  ];
  const pairs = plannedPairs(units, (u) => u.key);
  assert.equal(pairId("marianne", "hilda"), pairId("hilda", "marianne"));
  assert.deepEqual(pairs.get(pairId("hilda", "marianne")), { rank: "A+", by: ["Hilda", "Marianne"] });
  assert.deepEqual(pairs.get(pairId("byleth", "hilda")), { rank: "S", by: ["Hilda"] });
  assert.equal(pairs.size, 2);
  assert.equal(plannedTitle(pairs.get(pairId("byleth", "hilda"))), "Planned: S, in Hilda's plan");
  assert.equal(plannedTitle(pairs.get(pairId("hilda", "marianne"))), "Planned: A+, in Hilda's and Marianne's plans");
  // Who fell or left the army plans nothing any more, and no one plans with who fell.
  assert.equal(plannedPairs([units[0], { ...units[1], death: { manual: true } }], (u) => u.key).size, 1);
  assert.equal(plannedPairs([{ ...units[0], in_army: false }], (u) => u.key).size, 0);
  // A unit whose character isn't known plans nothing here.
  assert.equal(plannedPairs(units, () => null).size, 0);
}

// The planned battalion's Authority: met, short of it, or nothing to say when its rank isn't known.
{
  const battalions = [{ name: "Knights of Seiros", description: "", endurance: 30, authority: "C" }, { name: "Old", description: "", endurance: 20 }];
  const felix = unit({ name: "Felix", skills: { authority: { rank: "D+" } } });
  const planned = plan({ battalion: "Knights of Seiros" });
  assert.deepEqual(battalionReady(felix, planned, battalions), { battalion: "Knights of Seiros", needed: "C", now: "D+", met: false });
  assert.equal(battalionReady(unit({ skills: { authority: { rank: "B" } } }), planned, battalions).met, true);
  assert.equal(battalionReady(unit(), planned, battalions).now, "");
  assert.equal(battalionReady(felix, plan({ battalion: "Old" }), battalions), null);
  assert.equal(battalionReady(felix, plan(), battalions), null);
  assert.equal(battalionReady(felix, planned, undefined), null);
  // The Team plan counts it as one more thing left, and only once when Authority is also a skill target.
  assert.equal(teamPlanRow(felix, planned, null, undefined, [], tidy, battalions).left, 1);
  assert.equal(teamPlanRow(felix, planned, null, undefined, [], tidy).left, 0);
  assert.equal(teamPlanRow(felix, plan({ battalion: "Knights of Seiros", skills: { authority: "C" } }), null, undefined, [], tidy, battalions).left, 1);
}

// The exam: ranks and level both; a level nobody recorded is not a yes.
{
  const ready = { missing: [], ready: true };
  const row = (extra) => ({ cls: { level: 10 }, possible: true, needs: ready, ...extra });
  assert.equal(examNow(row(), 10), "yes");
  assert.equal(examNow(row(), 9), "no");
  assert.equal(examNow(row(), undefined), "unknown");
  assert.equal(examNow(row({ cls: { level: null } }), undefined), "yes");
  assert.equal(examNow(row({ possible: false }), 20), "no");
  assert.equal(examNow(row({ needs: { missing: [{ skill: "sword", rank: "C" }], ready: false } }), 20), "no");
  assert.equal(examNow(row({ cls: null }), 20), "no");
}
// A class that takes any one of several ranks is one step away, not one per alternative.
assert.equal(teamPlanRow(unit(), plan({ classes: ["Fighter"] }), "ferdinand", undefined, [fighter], tidy).left, 1);
