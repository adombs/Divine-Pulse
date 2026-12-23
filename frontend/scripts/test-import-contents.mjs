import assert from "node:assert/strict";
import test from "node:test";
import { checkLine, importContents, moreFindings, partNote, reprocessLine } from "../src/components/game-files/contents.ts";

const part = (id, present, detail = null) => ({ id, name: { thunder: "Thunder music", map: "Map art", music: "Music" }[id] ?? id, present, detail });

test("a current, full import lists its parts with their counts and no reprocess line", () => {
  const result = importContents({ outdated: false, contents: [part("music", true, "20 themes"), part("thunder", true)] });
  assert.deepEqual(result.rows.map((row) => row.note), ["20 themes", "Included"]);
  assert.deepEqual(result.adds, []);
});

test("an older import names what reprocessing adds", () => {
  const result = importContents({ outdated: true, contents: [part("music", true, "20 themes"), part("thunder", false), part("map", false)] });
  assert.deepEqual(result.adds, ["Thunder music", "Map art"]);
  assert.equal(result.rows[1].note, "Reprocess adds it");
  assert.equal(reprocessLine(result.adds), "Reprocess adds: Thunder music, Map art.");
});

test("a part the current importer couldn't find isn't promised by reprocessing", () => {
  const result = importContents({ outdated: false, contents: [part("thunder", false)] });
  assert.deepEqual(result.adds, []);
  assert.equal(result.rows[0].note, "Not found in your game files");
});

test("the bare warning stays for an older import with nothing missing, and older servers show no list", () => {
  assert.equal(reprocessLine([]), "Reprocess to update the game data.");
  assert.equal(reprocessLine(["Music"]), "Reprocess adds: Music.");
  assert.equal(reprocessLine(["A", "B", "C"]), "Reprocess adds: A, B, C.");
  assert.deepEqual(importContents({ outdated: true }).rows, []);
});

const found = (name, errors, warnings, items = []) => ({ id: name, name, errors, warnings, items });

test("a check says which parts have problems and what to do", () => {
  const result = { ok: false, checked: 2397, errors: ["x"], warnings: [], parts: [found("Portraits", 2, 1), found("Map art", 1, 0), found("Music", 0, 1)] };
  assert.equal(checkLine(result), "2,397 files checked: 3 problems in Portraits and Map art. Reprocess to replace the files.");
  assert.deepEqual(result.parts.map(partNote), ["2 problems, 1 note", "1 problem", "1 note"]);
});

test("a check that finds nothing, only notes, or couldn't run", () => {
  assert.equal(checkLine({ ok: true, checked: 1, errors: [], warnings: [], parts: [] }), "1 file checked: nothing missing or damaged.");
  assert.match(checkLine({ ok: true, checked: 5, errors: [], warnings: ["a"], parts: [found("Music", 0, 1)] }), /Some notes are below\.$/);
  assert.equal(checkLine({ ok: false, checked: 0, errors: ["no folder"], warnings: [] }), "0 files checked: the check failed.");
});

test("a part with more findings than it lists says how many", () => {
  assert.equal(moreFindings(found("Portraits", 1500, 0, Array(20).fill("a"))), "and 1,480 more");
  assert.equal(moreFindings(found("Music", 1, 0, ["a"])), "");
});
