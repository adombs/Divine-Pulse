import test from "node:test";
import assert from "node:assert/strict";
import { achievementsByBattle, achievementsFilename, achievementsPicture } from "../src/components/battle/achievementsCard.ts";
import { copyPicture } from "../src/exporting/clipboard.ts";

const battle = (title, started_at) => ({ title, started_at });
const state = (id, extra = {}) => ({ id, title: id, goal: `Do ${id}`, earned: null, progress: null, missed: false, ...extra });
const picture = (list) => achievementsPicture(list, (b) => b.title, (b) => b.started_at.slice(0, 10));

test("the earned ones come first, in the order they were earned, with their battle", () => {
  const p = picture([
    state("open", { progress: { have: 3, need: 5 } }),
    state("later", { earned: battle("Gronder", "2026-12-20T10:00:00Z") }),
    state("first", { earned: battle("Red Canyon", "2026-12-01T10:00:00Z") }),
  ]);
  assert.equal(p.count, "2 of 3 achievements");
  assert.deepEqual(p.achievements.map((a) => a.id), ["first", "later", "open"]);
  assert.deepEqual([p.achievements[0].foot, p.achievements[0].date, p.achievements[0].share], ["Red Canyon", "2026-12-01", null]);
});

test("an open one says how far it has got, and never past the end", () => {
  const [half, over, none, missed] = picture([
    state("half", { progress: { have: 5, need: 10 } }),
    state("over", { progress: { have: 12, need: 10 } }),
    state("none"),
    state("missed", { missed: true }),
  ]).achievements;
  assert.deepEqual([half.foot, half.share, half.date], ["5 of 10", 0.5, ""]);
  assert.equal(over.share, 1);
  assert.deepEqual([none.foot, none.share], ["", null]);
  assert.equal(missed.foot, "A unit was lost for good");
});

test("the file is named after the run", () => {
  assert.equal(achievementsFilename("Ironman #3"), "Ironman #3 achievements.png");
  assert.equal(achievementsFilename("  "), "Run achievements.png");
});

test("the clipboard is asked at once, before the picture is ready, and passes on a picture that failed", async (t) => {
  const asked = [];
  const had = { item: globalThis.ClipboardItem, nav: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
  t.after(() => {
    globalThis.ClipboardItem = had.item;
    if (had.nav) Object.defineProperty(globalThis, "navigator", had.nav);
  });
  globalThis.ClipboardItem = class { constructor(data) { this.data = data; } };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { write: async ([item]) => { asked.push("asked"); await item.data["image/png"]; } } } });
  let ready;
  const copying = copyPicture(() => new Promise((resolve) => { ready = resolve; }));
  assert.deepEqual(asked, ["asked"]);
  ready(new Blob(["png"]));
  await copying;
  await assert.rejects(copyPicture(async () => { throw new Error("no picture"); }), /no picture/);
});

test("each battle gets the achievements it earned, several together, and none for the open ones", () => {
  const a = { id: "a", ...battle("Gronder", "2026-12-20T10:00:00Z") };
  const b = { id: "b", ...battle("Red Canyon", "2026-12-01T10:00:00Z") };
  const by = achievementsByBattle([state("one", { earned: a }), state("open"), state("two", { earned: b }), state("three", { earned: a })]);
  assert.deepEqual([...by].map(([id, list]) => [id, list.map((x) => x.id)]), [["a", ["one", "three"]], ["b", ["two"]]]);
});
