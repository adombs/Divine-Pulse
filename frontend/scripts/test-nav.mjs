import test from "node:test";
import assert from "node:assert/strict";
import { fromHash, toHash } from "../src/routes.ts";
import { historyTab } from "../src/historyTabs.ts";

test("battle recording routes use the canonical id segment and preserve q", () => {
  const route = { page: "battle", id: "chapter 1/record", q: "unit key" };
  const hash = toHash(route);
  assert.equal(hash, "#/battle/chapter%201%2Frecord?q=unit%20key");
  assert.deepEqual(fromHash(hash), route);
});

test("History's tabs: the Overview for none, a character's stats and an unknown one; a log search is in the address", () => {
  assert.equal(historyTab(fromHash("#/history").tab), "overview");
  assert.equal(historyTab(fromHash("#/history/stats/ignatz").tab), "overview");
  assert.equal(historyTab(fromHash("#/history/nowhere").tab), "overview");
  assert.equal(historyTab(fromHash("#/history/battalions").tab), "battalions");
  assert.equal(toHash({ page: "history", tab: undefined, q: "level up" }), "#/history?q=level%20up");
  assert.equal(fromHash("#/history/bookmarks?q=level%20up").q, "level up");
});

test("old Characters page links open the Archive's Characters and Crests tabs", () => {
  assert.deepEqual(fromHash("#/characters/characters/hilda"), { page: "archive", tab: "characters", id: "hilda", q: undefined });
  assert.deepEqual(fromHash("#/characters/crests/Goneril"), { page: "archive", tab: "crests", id: "Goneril", q: undefined });
  assert.deepEqual(fromHash("#/characters"), { page: "archive", tab: "characters", id: undefined, q: undefined });
  assert.equal(toHash({ page: "archive", tab: "battalions", id: "Test Company" }), "#/archive/battalions/Test%20Company");
});

test("the Archive's cards are general only: no run stats, gear, abilities or battalion", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["../src/components/reference/CharactersPage.tsx", "../src/components/reference/ArchivePage.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const runField of ["base_values", "inventory", "unit.abilities", "unit.personal_ability", "unit.combat_arts", "accessory", "unit.battalion", "u.battalion", "BattalionPanel unit=", "BattalionBadge", "Equipped in your run", ">Yours<", "In this run"]) {
      assert.equal(source.includes(runField), false, `${file} shows run data (${runField})`);
    }
  }
});

test("malformed percent escapes safely fall back to Home", () => {
  assert.deepEqual(fromHash("#/battle/%E0%A4%A"), { page: "home" });
});

test("a battle link can open the replay at a unit's fall, alongside q", () => {
  const route = { page: "battle", id: "20261106-174856", q: undefined, fell: "raphael" };
  assert.equal(toHash(route), "#/battle/20261106-174856?fell=raphael");
  assert.deepEqual(fromHash(toHash(route)), route);
  assert.equal(toHash({ page: "battle", id: "b", q: "a key", fell: "b key" }), "#/battle/b?q=a%20key&fell=b%20key");
  assert.deepEqual(fromHash("#/battle/b"), { page: "battle", id: "b", q: undefined });
});

test("a battle link can open the replay at a log row (a log search's result)", () => {
  const route = { page: "battle", id: "b", q: undefined, moment: "b0l12" };
  assert.equal(toHash(route), "#/battle/b?moment=b0l12");
  assert.deepEqual(fromHash(toHash(route)), route);
});

test("the Roster's windows have addresses that keep the picked unit", async () => {
  const { ROSTER_WINDOWS, rosterWindows, windowOpen, windowRoute, withoutWindow } = await import("../src/rosterWindows.ts");
  assert.equal(ROSTER_WINDOWS.length, 7);
  // A paired phone has them all but Export Team; the PC has every one.
  assert.deepEqual(rosterWindows(false), ROSTER_WINDOWS);
  assert.deepEqual(rosterWindows(true).map((w) => w.id), ROSTER_WINDOWS.map((w) => w.id).filter((id) => id !== "export-team"));
  for (const { id } of ROSTER_WINDOWS) {
    const open = windowRoute({ page: "roster", id: "claude" }, id);
    assert.equal(toHash(open), `#/roster/${id}/claude`);
    assert.deepEqual({ ...fromHash(toHash(open)), q: undefined }, { ...open, q: undefined });
    assert.ok(windowOpen(fromHash(toHash(open)), id));
    assert.deepEqual(withoutWindow(open), { page: "roster", id: "claude" });
    assert.equal(toHash(windowRoute({ page: "roster" }, id)), `#/roster/${id}`);
  }
  assert.ok(!windowOpen({ page: "roster", id: "claude" }, "armory"));
  assert.ok(!windowOpen({ page: "archive", tab: "armory" }, "armory"));
  // From another page, the window opens over the Roster with no unit picked.
  assert.deepEqual(windowRoute({ page: "archive", tab: "classes", id: "Mage" }, "armory"), { page: "roster", tab: "armory" });
});
