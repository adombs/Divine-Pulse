import assert from "node:assert/strict";
import test from "node:test";
import { cleanPath, mergeNspPaths, splitPath } from "../src/components/game-files/selection.ts";

test("browsing another folder keeps earlier NSP files in order", () => {
  const base = mergeNspPaths([], ["C:\\Games\\base.nsp"]);
  const withUpdate = mergeNspPaths(base, ["D:\\Updates\\update.nsp", "E:\\DLC\\extra.nsp"]);
  assert.deepEqual(withUpdate, ["C:\\Games\\base.nsp", "D:\\Updates\\update.nsp", "E:\\DLC\\extra.nsp"]);
  assert.deepEqual(base, ["C:\\Games\\base.nsp"]);
});

test("duplicate Windows paths keep the first selection, including manual paths", () => {
  assert.deepEqual(mergeNspPaths(["C:\\Games\\base.nsp"], ["c:/games/BASE.nsp", "  \"D:\\Updates\\update.nsp\"  ", "D:/Updates/update.nsp", "", "  "]), ["C:\\Games\\base.nsp", "D:\\Updates\\update.nsp"]);
});

test("cancelling the picker preserves selection and removed files can be added again", () => {
  const selected = ["C:\\Games\\base.nsp", "D:\\Updates\\update.nsp"];
  assert.deepEqual(mergeNspPaths(selected, []), selected);
  const removed = selected.filter((path) => path !== "C:\\Games\\base.nsp");
  assert.deepEqual(mergeNspPaths(removed, ["C:\\Games\\base.nsp"]), ["D:\\Updates\\update.nsp", "C:\\Games\\base.nsp"]);
});

test("Mac paths pasted from Terminal or a shell lose their quotes and escapes; Windows paths keep backslashes", () => {
  assert.deepEqual(mergeNspPaths([], [
    "/Users/me/Switch/FE3H\\ Base\\ \\(1.0\\).nsp",
    "'/Users/me/Switch/FE3H Update.nsp'",
    "\"/Users/me/Switch/FE3H DLC.nsp\"",
    "/users/me/switch/fe3h base (1.0).nsp",
    "C:\\Games\\FE3H Base.nsp",
  ]), [
    "/Users/me/Switch/FE3H Base (1.0).nsp",
    "/Users/me/Switch/FE3H Update.nsp",
    "/Users/me/Switch/FE3H DLC.nsp",
    "C:\\Games\\FE3H Base.nsp",
  ]);
});

test("paths already selected are kept exactly as they are", () => {
  assert.deepEqual(mergeNspPaths(["/Users/me/odd\\name.nsp"], []), ["/Users/me/odd\\name.nsp"]);
});

test("the emulator's suggestions fill only the fields the player left empty, and say where they came from", async () => {
  const { suggestedStart } = await import("../src/components/game-files/selection.ts");
  const found = {
    keys: { path: "C:\\Users\\me\\AppData\\Roaming\\eden\\keys\\prod.keys", source: "Eden" },
    nsps: [
      { path: "D:\\Switch Games\\Fire Emblem Three Houses.nsp", part: "base", source: "Eden" },
      { path: "E:\\Ryu\\Fire Emblem Three Houses [010055D009F78800].nsp", part: "update", source: "Ryujinx" },
    ],
  };
  assert.deepEqual(suggestedStart([], "", found), {
    nsps: ["D:\\Switch Games\\Fire Emblem Three Houses.nsp", "E:\\Ryu\\Fire Emblem Three Houses [010055D009F78800].nsp"],
    keys: "C:\\Users\\me\\AppData\\Roaming\\eden\\keys\\prod.keys", nspsFrom: "Eden and Ryujinx", keysFrom: "Eden",
  });
  assert.deepEqual(suggestedStart(["C:\\mine.nsp"], "C:\\my.keys", found),
    { nsps: ["C:\\mine.nsp"], keys: "C:\\my.keys", nspsFrom: null, keysFrom: null });
  assert.deepEqual(suggestedStart([], "  ", { keys: null, nsps: [] }), { nsps: [], keys: "  ", nspsFrom: null, keysFrom: null });
  // A Mac path keeps a real backslash: suggestions are the server's own paths, not pasted text.
  assert.deepEqual(suggestedStart([], "", { keys: null, nsps: [{ path: "/Users/me/FE3H\\x.nsp", part: "base", source: "Eden" }] }).nsps,
    ["/Users/me/FE3H\\x.nsp"]);
});

test("a selected file shows its folder apart from its name", () => {
  assert.deepEqual(splitPath("D:\\Games\\FE3H\\base.nsp"), ["D:\\Games\\FE3H", "base.nsp"]);
  assert.deepEqual(splitPath("/games/dlc 1.nsp"), ["/games", "dlc 1.nsp"]);
  assert.deepEqual(splitPath("/base.nsp"), ["/", "base.nsp"]);
  assert.deepEqual(splitPath("base.nsp"), ["", "base.nsp"]);
});

test("a folder pasted with quotes is read without them", () => {
  assert.equal(cleanPath(' "C:\\Games\\FE3H dump" '), "C:\\Games\\FE3H dump");
  assert.equal(cleanPath("C:\\Games\\FE3H"), "C:\\Games\\FE3H");
});
