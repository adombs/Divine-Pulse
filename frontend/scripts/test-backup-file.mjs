import assert from "node:assert/strict";
import test from "node:test";
import { backupFileName, backupRuns, readBackup } from "../src/backupFile.ts";

const backup = (runs, more = {}) => JSON.stringify({ format: "divine-pulse-backup", version: 1, runs, skipped: [], ...more });

test("a file that can't be restored says why", () => {
  assert.throws(() => readBackup("not json"), /isn't a Divine Pulse backup/);
  assert.throws(() => readBackup("null"), /isn't a Divine Pulse backup/);
  assert.throws(() => readBackup(backup("all")), /isn't a Divine Pulse backup/);
  assert.throws(() => readBackup('{"format":"divine-pulse-run"}'), /Runs page/);
  assert.throws(() => readBackup(backup([{}], { version: 2 })), /newer version/);
  assert.throws(() => readBackup(backup([])), /no runs/);
});

test("the runs are listed with their battles, and which names are taken here, as the server compares them", () => {
  const file = readBackup(backup([{ run: { name: "Azure Moon" }, battles: [{}, {}] }, { run: { name: "New" }, battles: [] }]));
  assert.deepEqual(backupRuns(file, [" azure  moon! "]), [
    { name: "Azure Moon", battles: 2, here: true },
    { name: "New", battles: 0, here: false },
  ]);
});

test("damaged runs are listed, not a crash", () => {
  const file = readBackup(backup([null, 5, { run: null }, { run: { name: 7 }, battles: "x" }]));
  assert.deepEqual(backupRuns(file, []).map((r) => [r.name, r.battles]), Array(4).fill(["Unnamed run", 0]));
});

test("the file is named by the local date", () => {
  assert.equal(backupFileName(new Date(2026, 0, 5, 23, 30)), "Divine Pulse backup 2026-01-05.json");
});
