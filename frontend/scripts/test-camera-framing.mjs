import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { framed } = await vite.ssrLoadModule("/src/components/battle/framing.ts");

// The replay export's frame (replayStageLayout.ts) and its saved options (replayExportOptions.ts).
const stored = new Map();
let storageBroken = false;
globalThis.localStorage = {
  getItem: (key) => {
    if (storageBroken) throw new Error("storage unavailable");
    return stored.has(key) ? stored.get(key) : null;
  },
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: (key) => stored.delete(key),
};
const stage = await vite.ssrLoadModule("/src/components/battle/replayStageLayout.ts");
const exportOptions = await vite.ssrLoadModule("/src/components/battle/replayExportOptions.ts");
const { REPLAY_SPEEDS } = await vite.ssrLoadModule("/src/components/battle/replay.tsx");

// A 10-tile view on a 40 by 40 map at a 10% margin: one tile in from each edge must stay clear.
const size = [10, 10];
const high = [30, 30];
const frame = (from, follow, margin = 0.1) => framed(from, follow, size, 10, margin, high);

test("action a tile or more in from the edges: the camera stays put", () => {
  assert.deepEqual(frame([10, 10], [[11, 11]]), [10, 10], "on the inner edge, top left");
  assert.deepEqual(frame([10, 10], [[18, 18]]), [10, 10], "on the inner edge, bottom right");
  assert.deepEqual(frame([10, 10], [[12, 13], [17, 15]]), [10, 10], "several units, all in frame");
});

test("action too near an edge: the camera pans just far enough", () => {
  assert.deepEqual(frame([10, 10], [[10, 14]]), [9, 10], "on the left edge: one tile left");
  assert.deepEqual(frame([10, 10], [[19, 14]]), [11, 10], "on the right edge: one tile right");
  assert.deepEqual(frame([10, 10], [[25, 3]]), [17, 2], "well out of view: just enough to have it a tile in");
});

test("the margin follows the sensitivity, and the view stays on the map", () => {
  assert.deepEqual(frame([10, 10], [[12, 14]], 0.3), [9, 10], "a 3-tile margin pans sooner");
  assert.deepEqual(frame([10, 10], [[10, 14]], 0), [10, 10], "no margin: only once it leaves the view");
  assert.deepEqual(frame([10, 10], [[14, 14]], 0.5), [9.5, 9.5], "Centre: always centred");
  assert.deepEqual(frame([10, 10], [[0, 0]]), [0, 0], "the map's corner");
});

test("units too far apart for the margin, or no view before: centred on them", () => {
  assert.deepEqual(frame([10, 10], [[10, 14], [19, 14]]), [10, 10]);
  assert.deepEqual(frame(null, [[20, 20]]), [15.5, 15.5]);
});

const near = (actual, expected, message) => {
  assert.equal(actual.length, expected.length, message);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${message}: ${actual} is not ${expected}`));
};
const big = { w: 40, h: 40 };

test("export view: zoomed out shows the whole map with a little to spare", () => {
  near(stage.viewSize("landscape", true, 0, { w: 20, h: 15 }), [20.3, 15.3], "landscape");
  near(stage.viewSize("portrait", false, 0, { w: 20, h: 15 }), [20.3, 15.3], "portrait without the log");
});

test("export view: zoomed in, the short side has the tiles asked for and the long side fills the room", () => {
  const [across, down] = stage.viewSize("landscape", true, 10, big);
  assert.equal(down, 10, "16:9 with the log beside: 10 tiles down");
  assert.ok(across > down, "and more across");
  const [pAcross, pDown] = stage.viewSize("portrait", true, 10, big);
  assert.equal(pAcross, 10, "9:16 with the log under: 10 tiles across");
  assert.ok(pDown > pAcross, "and more down");
  const [wide] = stage.viewSize("landscape", false, 10, big);
  assert.ok(wide > across, "without the log the map gets the log's room too");
  assert.deepEqual(stage.viewSize("landscape", true, 10, { w: 8, h: 6 }), [8, 6], "never more than a small map");
});

test("export view: kept on the map, centred where it is bigger than the map", () => {
  const board = { w: 20, h: 15 };
  assert.deepEqual(stage.viewAround([10, 7.5], [10, 10], board), { w: 10, h: 10, x0: 5, y0: 2.5 }, "centred");
  assert.deepEqual(stage.viewAround([0, 0], [10, 10], board), { w: 10, h: 10, x0: 0, y0: 0 }, "top left corner");
  assert.deepEqual(stage.viewAround([20, 15], [10, 10], board), { w: 10, h: 10, x0: 10, y0: 5 }, "bottom right corner");
  assert.deepEqual(stage.viewAround([5, 5], [24, 10], board), { w: 24, h: 10, x0: -2, y0: 0 }, "wider than the map");
  assert.equal(stage.viewAround([3, 3], [20.3, 15.3], board), null, "the whole map: no zoom");
});

test("export view: widened to hold every unit it follows, up to the whole map", () => {
  assert.deepEqual(stage.fitView([], [10, 10], big), [10, 10], "nothing to follow");
  assert.deepEqual(stage.fitView([[2, 2], [3, 3]], [10, 10], big), [10, 10], "close together: unchanged");
  near(stage.fitView([[0, 0], [16, 0]], [10, 10], big), [19, 19], "16 tiles apart: a tile to spare each side, same shape");
  near(stage.fitView([[0, 0], [30, 0]], [10, 10], { w: 20, h: 15 }), [20.3, 20.3], "no wider than the whole map");
});

test("export frame: the map gets the room its view needs, the log the rest", () => {
  const beside = stage.stageLayout("landscape", true, 1);
  assert.match(beside.columns, /^\d+px minmax\(0, 1fr\)$/, "16:9: map column, then the log");
  assert.equal(beside.rows, `${stage.TITLE_H.landscape}px minmax(0, 1fr)`);
  const widest = parseInt(stage.stageLayout("landscape", true, 100).columns);
  assert.ok(parseInt(beside.columns) < widest, "a square view takes less width than a very wide one");
  assert.equal(parseInt(stage.stageLayout("landscape", true, 1000).columns), widest, "the log always keeps its least room");
  const under = stage.stageLayout("portrait", true, 1);
  assert.equal(under.columns, "minmax(0, 1fr)");
  assert.match(under.rows, new RegExp(`^${stage.TITLE_H.portrait}px \\d+px minmax\\(0, 1fr\\)$`), "9:16: title, map, then the log");
  assert.deepEqual(stage.stageLayout("feed", false, 1), { columns: "minmax(0, 1fr)", rows: `${stage.TITLE_H.feed}px minmax(0, 1fr)`, areas: '"title" "map"' }, "no log: title and map only");
});

test("export camera: the middle of what it follows, and the easing's ends", () => {
  assert.deepEqual(stage.centre([], 20, 15), [10, 7.5], "nothing to follow: the map's middle");
  assert.deepEqual(stage.centre([[2, 3], [6, 9]], 20, 15), [4.5, 6.5], "the middle of the tiles, not their corners");
  assert.equal(stage.easeInOut(0), 0);
  assert.equal(stage.easeInOut(1), 1);
  assert.ok(Math.abs(stage.easeInOut(0.5) - 0.5) < 1e-12);
  assert.equal(stage.easeInOut(-1), 0, "clamped below");
  assert.equal(stage.easeInOut(2), 1, "clamped above");
});

test("export options: defaults with nothing saved, and saved choices read back", () => {
  stored.clear();
  const fresh = exportOptions.loadOptions();
  assert.equal(fresh.tab, "format");
  assert.equal(fresh.resolution, 1080);
  assert.equal(fresh.fps, 30);
  assert.equal(fresh.quality, "high");
  assert.equal(fresh.version, "rain");
  assert.equal(fresh.volume, 75);
  assert.equal(fresh.replay.camera, "dynamic");
  stored.set(exportOptions.OPTIONS_KEY, JSON.stringify({ tab: "music", resolution: 2160, fps: 60, quality: "best", version: "thunder", volume: 0, customVolume: 100, replay: { speed: REPLAY_SPEEDS[0], camera: "static", pulses: false } }));
  const kept = exportOptions.loadOptions();
  assert.deepEqual([kept.tab, kept.resolution, kept.fps, kept.quality, kept.version, kept.volume, kept.customVolume], ["music", 2160, 60, "best", "thunder", 0, 100]);
  assert.deepEqual([kept.replay.speed, kept.replay.camera, kept.replay.pulses], [REPLAY_SPEEDS[0], "static", false]);
});

test("export options: bad or unreadable saved values fall back to the defaults", () => {
  stored.set(exportOptions.OPTIONS_KEY, JSON.stringify({ tab: "nope", resolution: 999, fps: 24, quality: "ultra", version: "snow", volume: 150, customVolume: 3.5, replay: { speed: 7, camera: "spin", mine: "nope", zoom: 99 } }));
  const bad = exportOptions.loadOptions();
  assert.deepEqual([bad.tab, bad.resolution, bad.fps, bad.quality, bad.version, bad.volume, bad.customVolume], ["format", 1080, 30, "high", "rain", 75, 75]);
  assert.deepEqual([bad.replay.speed, bad.replay.camera, bad.replay.mine, bad.replay.zoom], [1, "dynamic", "portraits", 5]);
  stored.set(exportOptions.OPTIONS_KEY, "{not json");
  assert.equal(exportOptions.loadOptions().resolution, 1080, "not JSON");
  storageBroken = true;
  try {
    assert.equal(exportOptions.loadOptions().quality, "high", "storage unavailable");
    assert.equal(exportOptions.loadOrientation(), "landscape", "storage unavailable");
  } finally {
    storageBroken = false;
  }
});

test("export options: the frame shape kept between visits", () => {
  stored.set(exportOptions.ORIENTATION_KEY, "feed");
  assert.equal(exportOptions.loadOrientation(), "feed");
  stored.set(exportOptions.ORIENTATION_KEY, "square");
  assert.equal(exportOptions.loadOrientation(), "landscape", "unknown shape");
  stored.delete(exportOptions.ORIENTATION_KEY);
  assert.equal(exportOptions.loadOrientation(), "landscape", "nothing kept");
});
