import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// Load the real module through the project's TS resolver.
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { dangerZones, dangerCells, dangerLayer, moveKind } = await vite.ssrLoadModule("/src/components/battle/dangerZone.ts");

const piece = (id, x, y, extra = {}) => ({ id, name: id, army: id.startsWith("a:"), x, y, span: 1, hp: 20, max: 20, down: false, class_name: "Soldier", weapon: "lance", sprite: {}, object: false, ...extra });
const tile = (effect, enter = "all") => ({ name: effect, kind: "plain", effect, avo: 0, defense: 0, res: 0, heal: 0, enter, wall_hp: 0 });
// 0 plain, 1 forest, 2 wall, 3 water (fliers only).
const tiles = { 0: tile("Normal"), 1: tile("Forest"), 2: tile("Impassable", "none"), 3: tile("Fliers only", "fliers") };
const grid = (rows) => rows.map((r) => [...r].map(Number));
const board = (rows, pieces) => ({ w: rows[0].length, h: rows.length, pieces, terrain: grid(rows), tiles, mapId: null });
const has = (zone, x, y) => zone.has(`${x},${y}`);

test("a lance unit reaches its movement plus one", () => {
  const b = board(["00000000", "00000000", "00000000"], [piece("e:1", 0, 1)]);
  const zone = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 3 } } }).get("e:1");
  assert.ok(has(zone, 4, 1)); // 3 moves + 1
  assert.ok(!has(zone, 5, 1));
  assert.ok(has(zone, 3, 0)); // 2 right, 1 up, then 1 more
});

test("forest costs two on foot, walls stop it, and an unread movement is 5", () => {
  const b = board(["0110000", "0220000"], [piece("e:1", 0, 0)]);
  const zone = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: null } } }).get("e:1");
  // 0 -> forest (2) -> forest (4) -> plain (5) and strikes one beyond.
  assert.ok(has(zone, 3, 0));
  assert.ok(has(zone, 4, 0));
  assert.ok(!has(zone, 5, 0));
  assert.ok(has(zone, 1, 1)); // the wall can be struck from beside it
});

test("bows reach two, not one; magic reaches one and two", () => {
  const b = board(["000000000"], [piece("e:1", 0, 0, { weapon: "bow" }), piece("e:2", 8, 0, { weapon: "reason" })]);
  const zones = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 0 }, 2: { slot: 2, side: "enemy", movement: 0 } } });
  // Their own tiles too: the game shades where a unit can stand as well as what it can strike.
  assert.deepEqual([...zones.get("e:1")].sort(), ["0,0", "2,0"]);
  assert.deepEqual([...zones.get("e:2")].sort(), ["6,0", "7,0", "8,0"]);
});

test("your units block the way; the enemy's own side can be passed but not ended on", () => {
  const b = board(["00000", "22022", "00000"], [piece("e:1", 2, 0), piece("a:1", 2, 1), piece("e:2", 0, 0)]);
  const zone = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 4 }, 2: { slot: 2, side: "enemy", movement: 0 } } }).get("e:1");
  assert.ok(has(zone, 2, 1)); // it can strike your unit in the gap
  assert.ok(!has(zone, 2, 2)); // but not walk through it
  const pass = board(["00000"], [piece("e:1", 0, 0), piece("e:2", 1, 0)]);
  const z2 = dangerZones(pass, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 2 }, 2: { slot: 2, side: "enemy", movement: 0 } } }).get("e:1");
  assert.ok(has(z2, 3, 0)); // past e:2 to (2,0), then strikes (3,0)
});

test("fliers cross water, others don't; allies, objects and the fallen aren't counted", () => {
  const rows = ["03330"];
  const flier = dangerZones(board(rows, [piece("e:1", 0, 0, { class_name: "Pegasus Knight" })]), { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 4 } } }).get("e:1");
  assert.ok(has(flier, 4, 0));
  const foot = dangerZones(board(rows, [piece("e:1", 0, 0)]), { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 4 } } }).get("e:1");
  assert.ok(!has(foot, 2, 0));
  const others = dangerZones(
    board(["000"], [piece("e:1", 0, 0), piece("e:2", 1, 0, { object: true }), piece("e:3", 2, 0, { down: true })]),
    { enemy_stats: { 1: { slot: 1, side: "ally", movement: 2 }, 2: { slot: 2, side: "object" }, 3: { slot: 3, side: "enemy" } } },
  );
  assert.equal(others.size, 0);
  assert.equal(moveKind("Paladin"), 2);
});

test("a tile close by but behind a wall is out of reach when the way around is longer than its movement", () => {
  // e:1 at (0,0); a wall row with its only gap at the far right. (0,2) is 2 tiles away as the crow flies.
  const b = board(["000000", "222220", "000000"], [piece("e:1", 0, 0)]);
  const short = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 4 } } }).get("e:1");
  assert.ok(!has(short, 0, 2)); // 2 tiles away as the crow flies, but behind the wall
  assert.ok(!has(short, 5, 1)); // the gap: (5,0) beside it is 5 moves away
  assert.ok(has(short, 5, 0)); // 4 moves to (4,0), then strike
  const long = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 7 } } }).get("e:1");
  assert.ok(has(long, 4, 2)); // through the gap: (5,2) is 7 moves, then strike (4,2)
  assert.ok(!has(long, 3, 2)); // standing beside it, at (4,2), would take 8
  assert.ok(!has(long, 0, 2));
});

test("a melee unit can't strike a tile when every tile beside it is walled off or held", () => {
  // Your unit a:1 at (2,1) with walls left and right, your a:2 below it: the only open side is above, at (2,0).
  const b = board(["00000", "22022", "00000"], [piece("e:1", 0, 0), piece("a:1", 2, 1), piece("a:2", 2, 2), piece("e:2", 2, 0)]);
  const zone = dangerZones(b, { enemy_stats: { 1: { slot: 1, side: "enemy", movement: 5 }, 2: { slot: 2, side: "enemy", movement: 0 } } }).get("e:1");
  assert.ok(!has(zone, 2, 1)); // e:2 holds the one tile it could strike from
});

test("enemies don't walk through a third army's units, and the third army doesn't walk through theirs", () => {
  const b = board(["00000", "22022", "00000"], [piece("e:1", 2, 0), piece("e:2", 2, 1)]);
  const stats = (side2) => ({ enemy_stats: { 1: { slot: 1, side: "enemy", movement: 3 }, 2: { slot: 2, side: side2, movement: 0 } } });
  assert.ok(has(dangerZones(b, stats("enemy")).get("e:1"), 1, 2)); // passes its own side through the gap
  assert.ok(!has(dangerZones(b, stats("third")).get("e:1"), 1, 2)); // a third army unit plugs the gap
  assert.ok(has(dangerZones(b, stats("third")).get("e:1"), 2, 1)); // but can be struck
});

test("cells count how many units reach a tile, or one unit's alone", () => {
  const zones = new Map([["e:1", new Set(["1,1", "2,1"])], ["e:2", new Set(["2,1"])]]);
  assert.deepEqual(dangerCells(zones).find((c) => c.x === 2).n, 2);
  assert.deepEqual(dangerCells(zones, "e:2"), [{ x: 2, y: 1, n: 1 }]);
});

test("the marked enemies' zones alone; no marks is everyone's", () => {
  const zones = new Map([["e:1", new Set(["1,1", "2,1"])], ["e:2", new Set(["2,1"])], ["e:3", new Set(["5,5"])]]);
  const tiles = (cells) => cells.map((c) => `${c.x},${c.y}:${c.n}`).sort();
  assert.deepEqual(tiles(dangerCells(zones, new Set(["e:1", "e:3"]))), ["1,1:1", "2,1:1", "5,5:1"]);
  assert.deepEqual(tiles(dangerCells(zones, new Set(["e:2"]))), ["2,1:1"]);
  assert.deepEqual(tiles(dangerCells(zones, new Set())), tiles(dangerCells(zones)));
  assert.deepEqual(tiles(dangerCells(zones, new Set(["e:9"]))), []); // a picked unit that has no zone (it fell) adds nothing
});

test("which zones the map shades: as in the game live, every enemy's on Always, none in a replay unless asked", () => {
  const b = board(["00000", "00000"], [piece("e:1", 0, 0), piece("e:2", 4, 1), piece("a:me", 2, 1)]);
  const stats = { 1: { slot: 1, side: "enemy", movement: 1 }, 2: { slot: 2, side: "enemy", movement: 1 } };
  // Live: what the game shows. Nothing on, nothing shaded; Danger Area on, everyone's; marked with A, red.
  assert.equal(dangerLayer(b, { enemy_stats: stats }, true, "game"), null);
  assert.equal(dangerLayer(b, { enemy_stats: stats, danger_area: true }, true, "game").all, true);
  const marked = dangerLayer(b, { enemy_stats: stats, danger_marked: [2] }, true, "game");
  assert.equal(marked.all, false);
  assert.deepEqual([...marked.marked], ["e:2"]);
  // Always: every enemy's, whatever the game shows.
  assert.equal(dangerLayer(b, { enemy_stats: stats }, true, "always").all, true);
  // A replayed board: none as in the game (it isn't known), every enemy's on Always, and nothing marked.
  assert.equal(dangerLayer(b, { enemy_stats: stats, danger_area: true, danger_marked: [1] }, false, "game"), null);
  const replay = dangerLayer(b, { enemy_stats: stats, danger_marked: [1] }, false, "always");
  assert.equal(replay.all, true);
  assert.equal(replay.marked.size, 0);
  assert.deepEqual([...replay.zones.keys()].sort(), ["e:1", "e:2"]);
});
