import test from "node:test";
import assert from "node:assert/strict";
import { createSequence, isFree, isTyping, shortcutSheet, stepIndex, GO_KEYS } from "../src/shortcuts.ts";

test("g then a letter goes to a page, only soon after", () => {
  const s = createSequence(1500);
  assert.deepEqual(s.press("g", 0), { kind: "pending" });
  assert.equal(s.waiting(10), true);
  assert.equal(s.waiting(60_000), false);  // long after g, a page's own key works again
  assert.deepEqual(s.press("r", 500), { kind: "go", page: "roster" });
  assert.equal(s.waiting(200), false);
  // Too late: the letter alone does nothing.
  s.press("g", 1000);
  assert.equal(s.press("h", 3000), null);
  // An unknown letter ends the sequence.
  s.press("g", 4000);
  assert.equal(s.press("z", 4100), null);
  assert.equal(s.press("r", 4200), null);
  // g g waits again.
  s.press("g", 5000);
  assert.deepEqual(s.press("g", 5100), { kind: "pending" });
  assert.deepEqual(s.press("B", 5200), { kind: "go", page: "battle" });
  assert.deepEqual(Object.values(GO_KEYS).sort(), ["archive", "battle", "history", "roster", "runs", "supports"]);
});

test("keys stay out of the way while typing or with a modifier", () => {
  assert.equal(isTyping({ tagName: "INPUT", type: "search" }), true);
  assert.equal(isTyping({ tagName: "input", type: "" }), true);
  assert.equal(isTyping({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTyping({ tagName: "INPUT", type: "range" }), false);
  assert.equal(isTyping({ tagName: "TEXTAREA" }), true);
  assert.equal(isTyping({ tagName: "SELECT" }), true);
  assert.equal(isTyping({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTyping({ tagName: "BUTTON" }), false);
  assert.equal(isTyping(null), false);
  assert.equal(isFree({ key: "j", target: { tagName: "BODY" } }), true);
  assert.equal(isFree({ key: "?", target: { tagName: "BODY" } }), true);
  assert.equal(isFree({ key: "j", target: { tagName: "INPUT", type: "text" } }), false);
  assert.equal(isFree({ key: "k", ctrlKey: true }), false);
  assert.equal(isFree({ key: "k", metaKey: true }), false);
  assert.equal(isFree({ key: "g", altKey: true }), false);
  assert.equal(isFree({ key: "j", defaultPrevented: true }), false);
});

test("stepping through a list stays inside it", () => {
  assert.equal(stepIndex(-1, 1, 5), 0);
  assert.equal(stepIndex(-1, -1, 5), 4);
  assert.equal(stepIndex(2, 1, 5), 3);
  assert.equal(stepIndex(4, 1, 5), 4);
  assert.equal(stepIndex(0, -1, 5), 0);
  assert.equal(stepIndex(0, 1, 0), -1);
});

test("the sheet lists every page key and names the platform's keys", () => {
  const pc = shortcutSheet(false);
  const mac = shortcutSheet(true);
  const anywhere = pc[0].lines.map((l) => l.what);
  for (const page of ["Roster", "Battle", "History", "Archive", "Supports", "Runs"]) assert.ok(anywhere.includes(`Go to ${page}`));
  assert.deepEqual(pc[0].lines.find((l) => l.what.startsWith("Search characters")).keys, [["Ctrl", "K"]]);
  assert.deepEqual(mac[0].lines.find((l) => l.what.startsWith("Search characters")).keys, [["⌘", "K"]]);
  assert.deepEqual(pc.map((g) => g.title), ["Anywhere", "Roster", "History", "Battle replay"]);
});

test("the ? sheet lists the Roster's window keys", () => {
  const roster = shortcutSheet(false).find((g) => g.title === "Roster");
  const keyed = Object.fromEntries(roster.lines.map((l) => [l.keys.map((k) => k.join("+")).join(" "), l.what]));
  assert.equal(keyed.b, "Open Before battle");
  assert.equal(keyed.c, "Open Compare units");
  // Neither clashes with the Roster's other keys.
  assert.equal(roster.lines.length, new Set(roster.lines.map((l) => l.keys.join())).size);
});
