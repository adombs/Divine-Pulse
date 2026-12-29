import assert from "node:assert/strict";
import test from "node:test";
import { importContents, reprocessLine } from "../src/components/game-files/contents.ts";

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
