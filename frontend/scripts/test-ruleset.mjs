import test from "node:test";
import assert from "node:assert/strict";
import {
  addRule, ALL_SUGGESTIONS, cleanRuleText, fitScale, hasRule, MAX_RULES, mergeRules, moveRule, readRulesetFile, rulesetFile, removeRule, restoreRule, revertRuleEdit, RULE_DESCRIPTION_LEN, RULE_NAME_LEN,
  RULE_CHECKS, RULE_SUGGESTIONS, ruleCheckId, ruleError, rulesetColumns, rulesetPageMs, RULES_PAGE_MAX_MS, RULES_PAGE_MIN_MS, sameRule, sanitizeRules, updateRule,
} from "../src/ruleset.ts";
import { createRuleSaves } from "../src/ruleSaves.ts";

const r = (name, description = "") => ({ name, description });

test("text is cleaned like the server cleans it", () => {
  assert.equal(cleanRuleText("  No \n Divine\tPulse  "), "No Divine Pulse");
});

test("a rule needs a name, fits the limits and isn't there twice", () => {
  assert.equal(ruleError(r("   "), []), "A rule needs a name.");
  assert.match(ruleError(r("x".repeat(RULE_NAME_LEN + 1)), []), /at most 60/);
  assert.match(ruleError(r("Ok", "x".repeat(RULE_DESCRIPTION_LEN + 1)), []), /at most 280/);
  assert.equal(ruleError(r("no divine-pulse"), [r("No Divine Pulse")]), "This run already has that rule.");
  assert.equal(ruleError(r("My own rule", "Anything goes"), [r("No Divine Pulse")]), null);
});

test("names in any alphabet are told apart", () => {
  const names = ["リセット禁止", "再行動なし", "Без сброса", "Règle à", "Règle é", "!!!", "???"];
  assert.deepEqual(sanitizeRules(names.map((n) => r(n))).map((x) => x.name), names);
  assert.equal(ruleError(r("без  СБРОСА!"), [r("Без сброса")]), "This run already has that rule.");
  assert.equal(ruleError(r("Règle e\u0301"), [r("Règle é")]), "This run already has that rule.");
  assert.equal(ruleError(r("!!!"), [r("!!!")]), "This run already has that rule.");
  assert.equal(ruleCheckId(r("Lord Can’t Fall")), "lord-fall");
});

test("adding keeps order, cleans, and refuses duplicates and overflow", () => {
  let rules = addRule([], r(" Maddening ", " Hard "));
  rules = addRule(rules, r("Classic mode"));
  assert.deepEqual(rules, [r("Maddening", "Hard"), r("Classic mode")]);
  assert.deepEqual(addRule(rules, r("MADDENING")), rules);
  const full = Array.from({ length: MAX_RULES }, (_, i) => r(`Rule ${i}`));
  assert.equal(addRule(full, r("One more")).length, MAX_RULES);
  assert.ok(hasRule(rules, "classic MODE"));
  assert.ok(!hasRule(rules, "No DLC"));
});

test("editing a rule may keep its own name but not take another's", () => {
  const rules = [r("A"), r("B")];
  assert.deepEqual(updateRule(rules, 0, r("a", "now described")), [r("a", "now described"), r("B")]);
  assert.deepEqual(updateRule(rules, 0, r("b")), rules);
  assert.deepEqual(updateRule(rules, 5, r("C")), rules);
});

test("removing and moving", () => {
  const rules = [r("A"), r("B"), r("C")];
  assert.deepEqual(removeRule(rules, 1).map((x) => x.name), ["A", "C"]);
  assert.deepEqual(moveRule(rules, 0, 2).map((x) => x.name), ["B", "C", "A"]);
  assert.deepEqual(moveRule(rules, 2, 0).map((x) => x.name), ["C", "A", "B"]);
  assert.deepEqual(moveRule(rules, 1, 99).map((x) => x.name), ["A", "C", "B"]);
  assert.deepEqual(moveRule(rules, 1, -5).map((x) => x.name), ["B", "A", "C"]);
  assert.deepEqual(moveRule(rules, 7, 0), rules);
});

test("anything saved is made safe", () => {
  assert.deepEqual(sanitizeRules(null), []);
  assert.deepEqual(sanitizeRules([{ name: "A" }, { name: "a" }, { description: "no name" }, 3, { name: " B ", description: 5 }]), [r("A"), r("B")]);
});

test("the suggestions are valid, distinct and short", () => {
  assert.ok(RULE_SUGGESTIONS.length >= 4);
  let rules = [];
  for (const s of ALL_SUGGESTIONS) {
    assert.equal(ruleError(s, rules), null, s.name);
    assert.ok(s.description.length > 0 && s.description.length <= 100, s.name);
    rules = addRule(rules, s);
  }
  assert.equal(rules.length, ALL_SUGGESTIONS.length);
  for (const name of ["Maddening", "Classic mode", "No Divine Pulse", "No DLC", "No auxiliary battles", "No bought stat boosters", "House only", "Byleth solo", "Randomized classes", "Nuzlocke"]) {
    assert.ok(hasRule(rules, name), name);
  }
});

test("the picture's columns and the page's time on screen", () => {
  assert.equal(rulesetColumns(3, false), 1);
  assert.equal(rulesetColumns(10, false), 2);
  assert.equal(rulesetColumns(30, false), 3);
  assert.equal(rulesetColumns(8, true), 1);
  assert.equal(rulesetColumns(30, true), 2);
  assert.equal(rulesetPageMs(0), RULES_PAGE_MIN_MS);
  assert.ok(rulesetPageMs(5) > rulesetPageMs(1));
  assert.equal(rulesetPageMs(MAX_RULES), RULES_PAGE_MAX_MS);
  assert.equal(fitScale(500, 1000), 1);
  assert.equal(fitScale(2000, 1000), 0.5);
  assert.equal(fitScale(0, 1000), 1);
});

test("a ruleset goes out to a file and comes back", () => {
  const rules = [r("Maddening", "Hard"), r("No DLC")];
  const file = rulesetFile("Azure Moon", rules);
  assert.equal(file.format, "divine-pulse-ruleset");
  assert.equal(file.run, "Azure Moon");
  assert.deepEqual(readRulesetFile(JSON.parse(JSON.stringify(file))), rules);
  assert.deepEqual(readRulesetFile([{ name: "A" }, { name: "a" }]), [r("A")]);
  assert.deepEqual(readRulesetFile({ format: "divine-pulse-run", run: { name: "X", ruleset: [{ name: "B", description: "b" }] }, battles: [] }), [r("B", "b")]);
  assert.throws(() => readRulesetFile({ format: "divine-pulse-battles", battles: [] }), /battles file/);
  assert.throws(() => readRulesetFile({ hello: 1 }), /no ruleset/);
  assert.throws(() => readRulesetFile("text"), /no ruleset/);
  assert.throws(() => readRulesetFile({ rules: [{ description: "no name" }] }), /no rules/);
});

test("imported rules are added after the run's own, without repeats", () => {
  assert.deepEqual(mergeRules([r("A"), r("B")], [r("b"), r("C")]).map((x) => x.name), ["A", "B", "C"]);
  const many = Array.from({ length: MAX_RULES }, (_, i) => r(`R${i}`));
  assert.equal(mergeRules(many, [r("Extra")]).length, MAX_RULES);
});

test("undo puts a removed rule back where it was, unless that can't be", () => {
  const rules = [r("A"), r("B", "Bee"), r("C")];
  const removed = removeRule(rules, 1);
  assert.deepEqual(restoreRule(removed, 1, r("B", "Bee")), rules);
  // Other changes since: it still goes back, clamped into the list.
  assert.deepEqual(restoreRule([r("A")], 5, r("B")).map((x) => x.name), ["A", "B"]);
  assert.deepEqual(restoreRule([], 0, r("B")).map((x) => x.name), ["B"]);
  // A rule of that name was added again, or there's no room.
  assert.deepEqual(restoreRule([r("A"), r("b")], 1, r("B")), [r("A"), r("b")]);
  const full = Array.from({ length: MAX_RULES }, (_, i) => r(`Rule ${i}`));
  assert.equal(restoreRule(full, 0, r("B")).length, MAX_RULES);
});

test("an edit is undone wherever the rule is now, unless it changed again or the old name is taken", () => {
  const rules = [r("A"), r("B", "Bee"), r("C")];
  const edited = updateRule(rules, 1, r("  Bravo ", "Bee!"));
  assert.deepEqual(revertRuleEdit(edited, r("  Bravo ", "Bee!"), r("B", "Bee")), rules);
  // Moved since: it's found where it is now.
  const moved = moveRule(edited, 1, 0);
  assert.deepEqual(revertRuleEdit(moved, r("Bravo", "Bee!"), r("B", "Bee")), [r("B", "Bee"), r("A"), r("C")]);
  // Removed or edited again since: unchanged.
  assert.deepEqual(revertRuleEdit(removeRule(edited, 1), r("Bravo", "Bee!"), r("B", "Bee")), [r("A"), r("C")]);
  const again = updateRule(edited, 1, r("Bravo", "Other"));
  assert.deepEqual(revertRuleEdit(again, r("Bravo", "Bee!"), r("B", "Bee")), again);
  // Another rule took the old name: unchanged.
  const taken = addRule(edited, r("b"));
  assert.deepEqual(revertRuleEdit(taken, r("Bravo", "Bee!"), r("B", "Bee")), taken);
});

test("a rule's check: the one it picked, else its name's, else none", () => {
  assert.equal(ruleCheckId(r("no divine-pulse")), "divine-pulse");
  assert.equal(ruleCheckId(r("No Lance users")), "none");
  assert.equal(ruleCheckId({ ...r("Max four units"), check: "low-man" }), "low-man");
  // "none" turns off a check the name would give.
  assert.equal(ruleCheckId({ ...r("Nuzlocke"), check: "none" }), "none");
  // Each check comes from a suggested rule, which carries its id.
  for (const c of RULE_CHECKS) {
    const s = ALL_SUGGESTIONS.find((x) => x.name === c.rule);
    assert.equal(s?.check, c.id, c.rule);
    assert.equal(ruleCheckId(r(c.rule)), c.id);
  }
});

test("a picked check is kept through saving, files and undo; unknown ones are dropped", () => {
  const own = { ...r("Max four units"), check: "low-man" };
  assert.deepEqual(sanitizeRules([own, { name: "Odd", check: "made-up" }, { name: "Off", check: "none" }]), [own, r("Odd"), { ...r("Off"), check: "none" }]);
  assert.deepEqual(readRulesetFile(JSON.parse(JSON.stringify(rulesetFile("Run", [own])))), [own]);
  assert.ok(sameRule(own, { ...own, name: " Max  four units " }));
  assert.ok(!sameRule(own, r("Max four units")));
  // Changing only the check is an edit that Undo takes back.
  const rules = [own];
  const edited = updateRule(rules, 0, { ...own, check: "none" });
  assert.equal(edited[0].check, "none");
  assert.deepEqual(revertRuleEdit(edited, { ...own, check: "none" }, own), rules);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** A ruleset being saved: `calls` are the saves on their way, `shown` every list put on the page. */
function saves(start) {
  const calls = [], shown = [], failures = [];
  const store = createRuleSaves((rules) => new Promise((resolve, reject) => calls.push({ rules, resolve: () => resolve(rules), reject })), (rules) => shown.push(rules), (e) => failures.push(e.message));
  store.reading()(start);
  return { calls, shown, failures, store };
}
const add = (store, name) => store.commit(addRule(store.current(), r(name)));

test("rules added faster than they are saved are all kept, and the page never goes back to a shorter list", async () => {
  const { calls, shown, store } = saves([]);
  add(store, "A");
  add(store, "B");
  assert.equal(calls.length, 1, "one save at a time");
  calls[0].resolve();
  await settle();
  add(store, "C");
  assert.deepEqual(shown.map((rules) => rules.length), [0, 1, 2, 3]);
  calls[1].resolve();
  await settle();
  calls[2].resolve();
  await settle();
  assert.deepEqual(calls.at(-1).rules, [r("A"), r("B"), r("C")]);
  assert.deepEqual(store.current(), [r("A"), r("B"), r("C")]);
});

test("a save that fails goes back to what is saved, unless a newer one is waiting", async () => {
  const { calls, failures, store } = saves([r("Kept")]);
  add(store, "A");
  add(store, "B");
  calls[0].reject(new Error("offline"));
  await settle();
  assert.deepEqual(failures, []);
  assert.equal(store.current().length, 3);
  calls[1].reject(new Error("offline"));
  await settle();
  assert.deepEqual(failures, ["offline"]);
  assert.deepEqual(store.current(), [r("Kept")]);
});

test("each change learns whether it was saved, also when a newer one carried it", async () => {
  const { calls, store } = saves([]);
  const answers = [];
  const change = (name) => add(store, name).then((ok) => answers.push([name, ok]));
  change("A");
  change("B");
  calls[0].reject(new Error("offline"));
  await settle();
  assert.deepEqual(answers, [], "B's save holds A too");
  calls[1].resolve();
  await settle();
  assert.deepEqual(answers, [["A", true], ["B", true]]);
  change("C");
  calls[2].reject(new Error("offline"));
  await settle();
  assert.deepEqual(answers.at(-1), ["C", false]);
});

test("rules read before a change don't undo it", async () => {
  const { calls, store } = saves([r("Kept")]);
  const answer = store.reading();
  add(store, "A");
  answer([r("Kept")]);
  assert.equal(store.current().length, 2);
  calls[0].resolve();
  await settle();
  answer([r("Kept")]);
  assert.equal(store.current().length, 2);
  store.reading()([r("From elsewhere")]);
  assert.deepEqual(store.current(), [r("From elsewhere")]);
});
