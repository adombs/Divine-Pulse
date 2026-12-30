import test from "node:test";
import assert from "node:assert/strict";
import { createRunBattles } from "../src/runBattlesStore.ts";

/** A fetch whose answers the test hands out, counting the reads. */
function stand() {
  const calls = [];
  const fetch = (runId) => new Promise((resolve, reject) => calls.push({ runId, resolve, reject }));
  return { calls, fetch };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const battle = (id) => ({ id });

test("several readers of one run and version share a single read", async () => {
  const { calls, fetch } = stand();
  const store = createRunBattles(fetch);
  let heard = 0;
  store.subscribe(() => { heard += 1; });
  store.want("r1", 0);
  store.want("r1", 0);
  store.want("r1", 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(store.get("r1", 0), { state: "loading" });
  calls[0].resolve([battle("a")]);
  await tick();
  assert.deepEqual(store.get("r1", 0), { state: "ready", battles: [battle("a")] });
  assert.ok(heard >= 1);
  store.want("r1", 0);
  assert.equal(calls.length, 1, "an open window asking again reads nothing new");
});

test("a new battle version reads the battles again, and a late answer for the old one is dropped", async () => {
  const { calls, fetch } = stand();
  const store = createRunBattles(fetch);
  store.want("r1", 0);
  store.want("r1", 1);
  assert.equal(calls.length, 2);
  calls[1].resolve([battle("new")]);
  calls[0].resolve([battle("old")]);
  await tick();
  assert.deepEqual(store.get("r1", 1), { state: "ready", battles: [battle("new")] });
  assert.deepEqual(store.get("r1", 0), { state: "loading" }, "an older version is not what is held");
});

test("a failed read is reported as a failure, not an empty list, and Try again reads once more", async () => {
  const { calls, fetch } = stand();
  const store = createRunBattles(fetch);
  store.want("r1", 2);
  calls[0].reject(new Error("offline"));
  await tick();
  assert.deepEqual(store.get("r1", 2), { state: "error" });
  store.want("r1", 2);
  assert.equal(calls.length, 1, "opening another window doesn't retry on its own");
  store.retry("r1", 2);
  assert.equal(calls.length, 2);
  assert.deepEqual(store.get("r1", 2), { state: "loading" });
  calls[1].resolve([]);
  await tick();
  assert.deepEqual(store.get("r1", 2), { state: "ready", battles: [] });
  store.retry("r1", 2);
  assert.equal(calls.length, 2, "Try again does nothing once the battles are read");
});

test("another run is read on its own", async () => {
  const { calls, fetch } = stand();
  const store = createRunBattles(fetch);
  store.want("r1", 0);
  store.want("r2", 0);
  assert.deepEqual(calls.map((c) => c.runId), ["r1", "r2"]);
  calls[0].resolve([battle("r1")]);
  await tick();
  assert.deepEqual(store.get("r2", 0), { state: "loading" });
});

test("History, Export Team and the Roster's windows on the active run share one read, and a finished battle refreshes them all", async () => {
  const { calls, fetch } = stand();
  const store = createRunBattles(fetch);
  // History, Export Team and the Runs page's active run card mount at battle version 4.
  for (let i = 0; i < 3; i++) store.want("active", 4);
  assert.equal(calls.length, 1);
  calls[0].resolve([battle("a")]);
  await tick();
  // A battle ends: every reader asks at version 5, and one read serves them.
  for (let i = 0; i < 3; i++) store.want("active", 5);
  assert.equal(calls.length, 2);
  calls[1].resolve([battle("a"), battle("b")]);
  await tick();
  assert.deepEqual(store.get("active", 5), { state: "ready", battles: [battle("a"), battle("b")] });
});
