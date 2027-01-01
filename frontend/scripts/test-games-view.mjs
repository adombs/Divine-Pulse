import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "./strip-types.mjs";
import { addPath, describeRunning, samePath, samePaths, SUPPORT_TEXT } from "../src/gamesView.ts";
import * as gamesModule from "../src/games.ts";
import { compareUnits, weaponRankTitle } from "../src/unitComparison.ts";
import { searchEntries } from "../src/quickSearch.ts";
import { ROSTER_WINDOWS } from "../src/rosterWindows.ts";
const { GAME_FEATURES, featuresOf, hasColumn, rosterSort, unitsOfGame, otherGameName } = gamesModule;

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
  assert.equal(featuresOf({ game: "fe3h" }), GAME_FEATURES.fe3h);
  assert.equal(featuresOf(null), GAME_FEATURES.fe3h);
  assert.equal(featuresOf({}), GAME_FEATURES.fe3h);
  assert.equal(featuresOf({ game: "fe99" }), GAME_FEATURES.fe3h);
  for (const key of ["ebst", "cha", "score", "luck", "dex"]) assert.ok(hasColumn(GAME_FEATURES.fe3h, key));
  assert.deepEqual(GAME_FEATURES.fe3h.hiddenPages, []);
  assert.equal(GAME_FEATURES.fe3h.rosterWindows.length, ROSTER_WINDOWS.length);
  assert.equal(otherGameName({ game: "fe3h" }), null);
  const units = [{ name: "Anna" }];
  assert.equal(unitsOfGame(units, "fe3h"), units);
  assert.equal(unitsOfGame(units, undefined), units);
});

test("an Awakening run has no Charm, eBST or battle columns, calls Dex Skl and sorts by name instead", () => {
  const fea = featuresOf({ game: "fea" });
  for (const key of ["ebst", "cha", "score", "luck"]) assert.equal(hasColumn(fea, key), false, key);
  for (const key of ["name", "hp", "mv", "str", "dex", "res"]) assert.ok(hasColumn(fea, key), key);
  assert.equal(fea.statLabels.dex, "Skl");
  assert.equal(fea.abilitiesLabel, "Skills");
  assert.deepEqual(rosterSort({ key: "ebst", dir: -1 }, fea), { key: "name", dir: 1 });
  assert.deepEqual(rosterSort({ key: "cha", dir: -1 }, fea), { key: "name", dir: 1 });
  assert.deepEqual(rosterSort({ key: "spd", dir: -1 }, fea), { key: "spd", dir: -1 });
  assert.deepEqual(rosterSort({ key: "ebst", dir: -1 }, { ...GAME_FEATURES.fe3h, ebst: false }), { key: "score", dir: -1 });
  assert.equal(otherGameName({ game: "fea" }), "Fire Emblem Awakening");
});

test("Three Houses offers every Roster window, and quick search lists only the game's", () => {
  assert.deepEqual([...GAME_FEATURES.fe3h.rosterWindows].sort(), ROSTER_WINDOWS.map((w) => w.id).sort());
  const found = (game) => searchEntries({ pages: [{ id: "roster", label: "Roster" }], units: [{ key: "a", name: "A" }], data: null, storyClasses: false, windows: featuresOf({ game }).rosterWindows }).map((e) => e.name);
  assert.ok(found("fe3h").includes("Unit story"));
  assert.ok(found("fea").includes("Compare units"));
  assert.ok(!found("fea").includes("Unit story"), "a story needs recorded battles");
});

test("an Awakening comparison has only its own stats", () => {
  const unit = (key, dex) => ({ key, values: { dex, cha: 0 }, ebst: 0, personal: null, cls: null, skills: {}, mastered: null, run: null });
  const [stats, ...rest] = compareUnits([unit("a", 5), unit("b", 7)], undefined, GAME_FEATURES.fea);
  assert.deepEqual(rest, []);
  assert.deepEqual(stats.rows.map((r) => r.label), ["Level", "HP", "Mv", "Str", "Mag", "Skl", "Spd", "Lck", "Def", "Res"]);
  assert.equal(compareUnits([unit("a", 5)]).length, 4);
});

test("quick search offers only the windows an Awakening run has", () => {
  const found = searchEntries({ pages: [], units: [{ key: "a", name: "Anna" }], data: null, storyClasses: false, windows: GAME_FEATURES.fea.rosterWindows });
  assert.deepEqual(found.filter((e) => e.kind === "Roster window").map((e) => e.route.tab), ["compare-units", "armory", "fallen"]);
});

test("an Awakening unit is never a Three Houses character, whatever it is called", async () => {
  globalThis.games = gamesModule;
  const source = await readFile(new URL("../src/portraits.ts", import.meta.url), "utf8");
  const stubs = `
    const { featuresOf } = globalThis.games;
    const loadGameJson = async (path) => path === "data/portraits.json"
      ? { app_keys: { anna: "a.png", byleth_m: "b.png" }, characters: { 1046: { name: "Anna", part1: "a.png" } } } : null;
    const loadGameText = async () => ({});
    const gameLanguage = () => "en", canonical = () => null, spoilerShown = () => false, bundledPortrait = (f) => f;
    const onRoster = () => true, objectIcon = () => null, OBJECT_NAMES = new Set();
  `;
  const body = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, ""));
  const portraits = await import(`data:text/javascript,${encodeURIComponent(`${stubs}\n${body}`)}`);
  await portraits.loadPortraitIndex();
  const unit = (name, extra) => ({ name, class_name: "", personal_ability: "", gender: "Female", ...extra });
  assert.equal(portraits.characterKeyOfUnit(unit("Anna")), "anna");
  for (const name of ["Anna", "Byleth", "Chrom"]) {
    const [awakening] = unitsOfGame([unit(name)], "fea");
    assert.equal(portraits.characterKeyOfUnit(awakening), null, name);
    assert.equal(portraits.portraitUrl(awakening, false), null, name);
  }
});

test("a game read for its roster says battles aren't", () => {
  assert.equal(SUPPORT_TEXT.roster.listed, "Roster read live; battles aren't yet");
  const roster = games.map((g) => ({ ...g, support: "roster" }));
  assert.match(describeRunning(running({ game: "fea" }), roster).detail, /battles aren't read yet/);
});

test("an Awakening comparison lines up levels and the weapons any of the units uses", () => {
  const unit = (key, level, exp, weapons) => ({ key, values: {}, ebst: 0, personal: null, cls: null, skills: {}, mastered: null, run: null, level, exp, weapons });
  const [stats, ranks] = compareUnits([
    unit("a", 3, 10, { sword: { rank: "D", exp: 4 } }),
    unit("b", 3, 45, { sword: { rank: "D", exp: 9 }, tome: { rank: "E", exp: 0 } }),
    unit("c", null, null, undefined),
  ], undefined, GAME_FEATURES.fea);
  assert.deepEqual(stats.rows[0].cells.map((c) => [c.value, c.title]), [[3, "10 EXP"], [3, "45 EXP"], [null, undefined]]);
  assert.deepEqual(stats.rows[0].best, [false, false, false]);
  assert.deepEqual(ranks.rows.map((r) => [r.label, ...r.cells.map((c) => c.text ?? null)]), [["Sword", "D", "D", null], ["Tome", null, "E", null]]);
  assert.deepEqual(ranks.rows[0].best, [false, true, false]);
});

test("a weapon rank says what the next one takes", () => {
  assert.equal(weaponRankTitle("sword", { rank: "C", exp: 12 }), "Sword: C, 12 of 25 EXP to B");
  assert.equal(weaponRankTitle("tome", { rank: "A", exp: 5 }), "Tome: A, the highest rank");
});

test("only a game that reads levels has the Level column", () => {
  assert.equal(hasColumn(GAME_FEATURES.fea, "level"), true);
  assert.equal(hasColumn(GAME_FEATURES.fe3h, "level"), false);
});
