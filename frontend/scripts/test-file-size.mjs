import test from "node:test";
import assert from "node:assert/strict";
import { fileSize } from "../src/format.ts";

test("sizes on disk read as file managers show them", () => {
  assert.equal(fileSize(0), "0 KB");
  assert.equal(fileSize(200), "1 KB");
  assert.equal(fileSize(812 * 1024), "812 KB");
  assert.equal(fileSize(4.2 * 1024 * 1024), "4.2 MB");
  assert.equal(fileSize(21 * 1024 * 1024), "21 MB");
  assert.equal(fileSize(1.25 * 1024 ** 3), "1.3 GB");
  assert.equal(fileSize(Number.NaN), "0 KB");
});

test("erasing every deleted run names what goes, the space it frees, and that it can't be undone", async () => {
  const { eraseAllDeletedQuestion } = await import("../src/storageActions.ts");
  const two = eraseAllDeletedQuestion([{ name: "VW", battle_count: 3 }, { name: "SS", battle_count: 1 }], 5 * 1024 * 1024);
  assert.match(two, /^Erase 2 deleted runs, with 4 battles, for good\? This frees about 5\.0 MB\./);
  assert.match(two, /can't be undone: they can no longer be restored/);
  const one = eraseAllDeletedQuestion([{ name: "Maddening", battle_count: 0 }], 2048);
  assert.match(one, /^Erase deleted run "Maddening" for good\? This frees about 2 KB\./);
  assert.match(one, /it can no longer be restored/);
});

test("a backup is named after the day on the player's own clock", async () => {
  const { localDay } = await import("../src/storageActions.ts");
  assert.equal(localDay(new Date(2026, 11, 9, 23, 30)), "2026-12-09");
  assert.equal(localDay(new Date(2026, 0, 1, 0, 5)), "2026-01-01");
});
