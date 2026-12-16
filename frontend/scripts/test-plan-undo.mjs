import assert from "node:assert/strict";
import { putBack, putBackKey } from "../src/planUndo.ts";
import { putBackBookmark, MAX_BOOKMARKS } from "../src/bookmarks.ts";

// Undo for one-click removals (#372): the entry goes back where it was.
assert.deepEqual(putBack(["Myrmidon", "Mercenary"], "Swordmaster", 1), ["Myrmidon", "Swordmaster", "Mercenary"]);
assert.deepEqual(putBack(["Myrmidon"], "Swordmaster", 5), ["Myrmidon", "Swordmaster"], "a shorter list gets it at the end");
assert.deepEqual(putBack([], "Vantage", 2), ["Vantage"]);
assert.deepEqual(putBack(["Vantage", "Darting Blow"], "Vantage", 0), ["Vantage", "Darting Blow"], "already back: unchanged");
const partners = [{ partner: "lysithea", rank: "A" }];
assert.deepEqual(putBack(partners, { partner: "claude", rank: "B" }, 0, (a, b) => a.partner === b.partner), [{ partner: "claude", rank: "B" }, { partner: "lysithea", rank: "A" }]);
assert.deepEqual(putBack(partners, { partner: "lysithea", rank: "S" }, 0, (a, b) => a.partner === b.partner), partners, "a partner added again keeps the new rank");

assert.deepEqual(Object.entries(putBackKey({ sword: "A", reason: "B" }, "axe", "C", 1)), [["sword", "A"], ["axe", "C"], ["reason", "B"]]);
assert.deepEqual(putBackKey({ axe: "B" }, "axe", "C", 0), { axe: "B" }, "a target set again since stays");
assert.deepEqual(Object.keys(putBackKey({ sword: "A" }, "bow", "D", 9)), ["sword", "bow"]);

const mark = (key, t, label = "") => ({ key, t, label });
assert.deepEqual(putBackBookmark([mark("a", 10), mark("c", 30)], mark("b", 20, "the crit")), [mark("a", 10), mark("b", 20, "the crit"), mark("c", 30)]);
assert.deepEqual(putBackBookmark([mark("b", 20)], mark("b", 20, "old label")), [mark("b", 20)], "starred again: unchanged");
const full = Array.from({ length: MAX_BOOKMARKS }, (_, i) => mark(`k${i}`, i));
assert.equal(putBackBookmark(full, mark("x", 5)).length, MAX_BOOKMARKS, "a full list stays full");
console.log("plan and bookmark undo tests passed");
