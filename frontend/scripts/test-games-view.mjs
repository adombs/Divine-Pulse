import { test } from "node:test";
import assert from "node:assert/strict";
import { addPath, describeRunning, samePath, samePaths } from "../src/gamesView.ts";
import { GAME_FEATURES, featuresOf } from "../src/games.ts";

const games = [
  { id: "fe3h", name: "Fire Emblem: Three Houses", console: "switch", console_name: "Nintendo Switch", support: "full" },
  { id: "fea", name: "Fire Emblem Awakening", console: "3ds", console_name: "Nintendo 3DS", support: "detect" },
];
const running = (over) => ({ name: "Citra", console: "3ds", console_name: "Nintendo 3DS", pid: 1, path: null, game: null, title: "", added: false, ...over });
const CITRA = String.raw`D:\Citra\citra-qt.exe`;

test("paths are added once, trimmed and unquoted", () => {
  assert.deepEqual(addPath([], `  "${CITRA}" `), [CITRA]);
  assert.deepEqual(addPath([CITRA], "d:/citra/CITRA-QT.EXE"), [CITRA]);
  assert.deepEqual(addPath(["a"], "   "), ["a"]);
  assert.ok(samePath("C:/x/", String.raw`c:\X`));
  assert.ok(samePaths(["a", "b"], ["a", "b"]) && !samePaths(["a"], ["b"]));
});

test("a running program says which game is open and whether it is read", () => {
  assert.equal(describeRunning(running({ game: "fea", title: "Citra | Fire Emblem Awakening" }), games).headline, "Fire Emblem Awakening on Citra (Nintendo 3DS)");
  assert.match(describeRunning(running({ game: "fea" }), games).detail, /isn't read yet/);
  assert.match(describeRunning(running({ name: "Eden", console_name: "Nintendo Switch", game: "fe3h" }), games).detail, /reads this game/);
  const idle = describeRunning(running({ title: "Citra Nightly 2104" }), games);
  assert.equal(idle.headline, "Citra (Nintendo 3DS): no supported game open");
  assert.equal(idle.detail, "Window: Citra Nightly 2104");
  assert.equal(describeRunning(running({ name: "MyCitra", console_name: null }), games).detail, "No window title to read the game from");
});

test("a Three Houses run, one from before games and no run at all have every Three Houses feature", () => {
  assert.deepEqual(featuresOf({ game: "fe3h" }), { ebst: true, battalions: true, routes: true });
  assert.equal(featuresOf(null), GAME_FEATURES.fe3h);
  assert.equal(featuresOf({}), GAME_FEATURES.fe3h);
});

test("an Awakening run hides eBST, battalions and routes; a game this build doesn't know is Three Houses", () => {
  assert.deepEqual(featuresOf({ game: "fea" }), { ebst: false, battalions: false, routes: false });
  assert.equal(featuresOf({ game: "fe99" }), GAME_FEATURES.fe3h);
});
