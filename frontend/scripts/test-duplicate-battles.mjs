import test from "node:test";
import assert from "node:assert/strict";
import { defaultKeep, discardFor } from "../src/duplicateChoice.ts";
import { duplicateGroupsNow, refreshDuplicates, resolveDuplicates, restoreDuplicates, setDuplicateRun } from "../src/duplicateBattles.ts";

const copy = (id) => ({ id, started_at: "", ended_at: null, seconds: 1, turn: 1, enemies_defeated: 0, enemies_start: 0, log_len: 0 });
const group = (best) => ({ scenario: 3, quest: null, name: "x", best, battles: [copy("c"), copy("b"), copy("a")] });

test("the server's best copy is preselected, else the newest", () => {
  assert.equal(defaultKeep(group("a")), "a");
  assert.equal(defaultKeep(group("zzz")), "c");
});

test("keeping one copy discards the rest", () => {
  assert.deepEqual(discardFor(group("a"), "b"), ["c", "a"]);
});

// The store behind every page header's repeated-battle warning (duplicateBattles.ts).

const ok = (body) => ({ ok: true, status: 200, statusText: "", json: async () => body, text: async () => JSON.stringify(body) });
const groupsOf = (...names) => ({ groups: names.map((name) => ({ ...group("a"), name })) });
const names = () => duplicateGroupsNow().map((g) => g.name);

/** Replies to each request with what `answer(url, init)` returns (a value, or a promise of one); records the URLs. */
async function withServer(answer, run) {
  const original = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(`${init?.method ?? "GET"} ${url}`); return ok(await answer(url, init)); };
  try { return await run(asked); } finally { globalThis.fetch = original; setDuplicateRun(null); }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("pointing the store at a run loads that run's repeats", async () => {
  await withServer(() => groupsOf("Battle of the Eagle and Lion"), async (asked) => {
    setDuplicateRun("run one");
    await settle();
    assert.deepEqual(asked, ["GET /api/runs/run%20one/battles/duplicates"]);
    assert.deepEqual(names(), ["Battle of the Eagle and Lion"]);
  });
});

test("a slow reply for a run the player has left is dropped", async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  await withServer((url) => (url.includes("/runs/a/") ? slow : groupsOf("from b")), async () => {
    setDuplicateRun("a");
    setDuplicateRun("b");
    await settle();
    assert.deepEqual(names(), ["from b"]);
    release(groupsOf("from a"));
    await settle();
    assert.deepEqual(names(), ["from b"], "run a's late reply must not replace run b's warning");
  });
});

test("switching runs clears the warning at once, and a failed reload keeps the last groups", async () => {
  let fail = false;
  await withServer(() => { if (fail) throw new Error("offline"); return groupsOf("kept"); }, async () => {
    setDuplicateRun("a");
    await settle();
    fail = true;
    await refreshDuplicates();
    assert.deepEqual(names(), ["kept"]);
    setDuplicateRun("b");
    assert.deepEqual(names(), [], "the new run starts with no warning");
  });
});

test("an empty answer leaves the shared empty list, so the header doesn't redraw for nothing", async () => {
  await withServer(() => ({ groups: [] }), async () => {
    const before = duplicateGroupsNow();
    setDuplicateRun("a");
    await settle();
    assert.equal(duplicateGroupsNow(), before);
  });
});

test("resolving sends the choice for the active run; restoring into another run leaves the active one's warning", async () => {
  await withServer((url) => (url.endsWith("/resolve") ? groupsOf("after resolve") : url.endsWith("/restore") ? groupsOf("other run") : groupsOf("first")), async (asked) => {
    setDuplicateRun("a");
    await settle();
    await resolveDuplicates("keep-me", ["drop-me"]);
    assert.deepEqual(names(), ["after resolve"]);
    assert.ok(asked.some((u) => u.startsWith("POST /api/runs/a/battles/")), asked.join("\n"));
    await restoreDuplicates("z", ["x"]);
    assert.deepEqual(names(), ["after resolve"]);
    await restoreDuplicates("a", ["x"]);
    assert.deepEqual(names(), ["other run"]);
  });
});

test("with no run there is nothing to ask or resolve", async () => {
  await withServer(() => { throw new Error("must not be asked"); }, async (asked) => {
    setDuplicateRun(null);
    await refreshDuplicates();
    await resolveDuplicates("x", []);
    assert.deepEqual(asked, []);
    assert.deepEqual(names(), []);
  });
});
