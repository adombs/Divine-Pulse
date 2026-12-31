import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { bestMarks, firstPicks, compareRuns } = await vite.ssrLoadModule("/src/components/battle/runComparison.ts");
const { createComparedRuns } = await vite.ssrLoadModule("/src/components/battle/comparedRuns.ts");
const { battleSlot } = await vite.ssrLoadModule("/src/components/battle/scenarios.ts");

const unit = (key, overrides = {}) => ({ key, name: `Test ${key}`, class_name: "Synthetic Class", start_level: 1, level: 2, start: { hp: 20 }, now: { hp: 21 },
  on_map: true, combats: 2, defeats: 1, damage_dealt: 10, damage_taken: 3, healing_given: 0, healed: 0, tiles_moved: 5, level_ups: 1, gains: {},
  weapon_uses: 2, spells_cast: 0, item_uses: 0, ...overrides });
let n = 0;
const battle = (scenario, overrides = {}) => { n += 1; const day = String(n).padStart(2, "0");
  return { id: `b${n}`, run_id: "r", started_at: `2026-01-${day}T00:00:00Z`, ended_at: `2026-01-${day}T00:01:00Z`, active: false, seconds: 100, scenario,
    units: [unit("alpha")], events: [], log: [], branches: [], enemy_stats: {}, enemy_labels: {}, map_steps: [], trend: [], turn: 5, enemies_start: 1,
    divine_pulses: 0, level_ups: 1, stat_points: 0, weapon_uses: 2, spells_cast: 0, item_uses: 0, ...overrides }; };

test("the lowest figure is best, and only when runs differ", () => {
  assert.deepEqual(bestMarks([5, 3, 9]), [false, true, false]);
  assert.deepEqual(bestMarks([4, 4]), [false, false], "a tie marks no one");
  assert.deepEqual(bestMarks([4, null]), [false, false], "one known figure has nothing to beat");
  assert.deepEqual(bestMarks([null, 2, 2, 7]), [false, true, true, false]);
});

test("a chapter's slot is the same on every route, and story chapters come in order", () => {
  const vw = battleSlot(battle(22, { route: "vw" }));
  const ss = battleSlot(battle(22, { route: "ss" }));
  assert.equal(vw.key, ss.key);
  assert.equal(battleSlot(battle(3)).order < battleSlot(battle(7)).order, true);
  assert.equal(battleSlot(battle(7)).order < battleSlot(battle(40)).order, true, "paralogues follow the story");
});

test("runs line up by chapter and list the battles they don't share", () => {
  const a = { id: "a", name: "Run A", battles: [battle(7, { turn: 8, seconds: 300, divine_pulses: 2 }), battle(40, { turn: 6 })] };
  const b = { id: "b", name: "Run B", battles: [battle(7, { turn: 6, seconds: 400, units: [unit("alpha", { on_map: false })] }), battle(3, { turn: 4 })] };
  const { chapters, totals, top } = compareRuns([a, b]);
  assert.equal(chapters.length, 3);
  const keys = chapters.map((c) => c.key);
  assert.deepEqual(keys, ["scenario:3", "scenario:7", "scenario:40"]);
  const shared = chapters[1];
  assert.deepEqual(shared.cells.map((c) => c.turns), [8, 6]);
  assert.deepEqual(shared.best.turns, [false, true]);
  assert.deepEqual(shared.best.seconds, [true, false]);
  assert.deepEqual(shared.cells.map((c) => c.lost), [0, 1]);
  assert.deepEqual(shared.best.lost, [true, false]);
  assert.deepEqual(shared.best.pulses, [false, true], "fewer Divine Pulses is better");
  assert.equal(chapters[0].cells[0], null, "a chapter one run never fought");
  assert.deepEqual(chapters[0].best.turns, [false, false]);
  assert.deepEqual(totals.map((t) => t.battles), [2, 2]);
  assert.equal(totals[0].seconds, 400);
  assert.equal(totals[0].turns, 14);
  assert.equal(totals[1].losses, 1);
  assert.equal(top.length, 2);
  assert.equal(top[0][0].name, "Test alpha");
});

test("an unfinished battle is left out, and an empty run has no chapters", () => {
  const live = { id: "l", name: "Live", battles: [battle(7, { active: true, ended_at: null })] };
  const empty = { id: "e", name: "Empty", battles: [] };
  const { chapters, totals, top } = compareRuns([live, empty]);
  assert.deepEqual(chapters, []);
  assert.equal(totals[0].battles, 0);
  assert.deepEqual(top, [[], []]);
});

test("a comparison opens with the run looked at and the last played other one with battles", () => {
  const run = (id, day, battle_count = 3) => ({ id, updated_at: `2026-01-0${day}T10:00:00Z`, battle_count });
  const runs = [run("a", 1), run("b", 4, 0), run("c", 2), run("d", 3)];
  assert.deepEqual(firstPicks(runs, "a"), ["a", "d"]);
  assert.deepEqual(firstPicks(runs, "d"), ["d", "c"]);
  assert.deepEqual(firstPicks(runs, null), ["b", "d"]);
  assert.deepEqual(firstPicks([run("a", 1)], "a"), ["a"]);
});

const settle = () => new Promise((r) => setTimeout(r, 0));
function reads() {
  const calls = [];
  const redraws = { n: 0 };
  const store = createComparedRuns((id) => new Promise((resolve, reject) => calls.push({ id, resolve, reject })), () => { redraws.n += 1; });
  return { calls, redraws, store };
}

test("a run saved while Compare runs is open is read again, its last figures up until then", async () => {
  const { calls, store } = reads();
  store.want("a", "v1");
  store.want("a", "v1");
  assert.equal(calls.length, 1, "one read per save");
  calls[0].resolve(["one"]);
  await settle();
  store.want("a", "v2");
  assert.equal(calls.length, 2);
  assert.deepEqual(store.get("a"), { battles: ["one"] }, "not back to loading");
  calls[1].resolve(["one", "two"]);
  await settle();
  assert.deepEqual(store.get("a"), { battles: ["one", "two"] });
});

test("saves arriving faster than the reads still show, newest last", async () => {
  const { calls, store } = reads();
  store.want("a", "v1");
  store.want("a", "v2");
  store.want("a", "v3");
  calls[1].resolve(["v2"]);
  await settle();
  assert.deepEqual(store.get("a"), { battles: ["v2"] });
  calls[0].resolve(["v1"]);
  await settle();
  assert.deepEqual(store.get("a"), { battles: ["v2"] }, "a late answer to an older read is dropped");
  calls[2].reject(new Error("offline"));
  await settle();
  assert.deepEqual(store.get("a"), { battles: ["v2"] }, "a failed refresh keeps what is shown");
});

test("a run that never loaded says so, and Try again reads it once more", async () => {
  const { calls, redraws, store } = reads();
  store.want("a", "v1");
  calls[0].reject(new Error("offline"));
  await settle();
  assert.equal(store.get("a"), "error");
  assert.equal(redraws.n, 1);
  store.retry();
  assert.equal(store.get("a"), undefined);
  store.want("a", "v1");
  assert.equal(calls.length, 2);
  calls[1].resolve([]);
  await settle();
  assert.deepEqual(store.get("a"), { battles: [] });
});

test("the comparison as a Markdown table: a column per run, the best figures bold, names escaped", async () => {
  const { comparisonText } = await vite.ssrLoadModule("/src/components/battle/comparisonTable.ts");
  const a = { id: "a", name: "Run|A", battles: [battle(7, { turn: 8, seconds: 300 })] };
  const b = { id: "b", name: "Run B", battles: [battle(7, { turn: 6, seconds: 300 }), battle(3, { turn: null })] };
  const lines = comparisonText(["Run|A", "Run B"], compareRuns([a, b])).trimEnd().split("\n");
  assert.equal(lines[0], "|  | Run\\|A | Run B |");
  assert.equal(lines[1], "| --- | --- | --- |");
  assert.equal(lines[2], "| Battles | 1 | 2 |");
  assert.match(lines.find((l) => l.includes("Chapter by chapter")), /turns \/ time \/ lost \/ pulses/);
  assert.ok(lines.some((l) => l.endsWith("| 8 / 5:00 / 0 / 0 | **6** / 5:00 / 0 / 0 |")), lines.join("\n"));
  assert.ok(lines.some((l) => l.includes(" | — | — / ")), "not in run A, and its turns weren't read in run B");
  // Every row has the same number of columns, or the table falls apart.
  assert.deepEqual([...new Set(lines.map((l) => l.replaceAll("\\|", "").split("|").length))], [5]);
});
