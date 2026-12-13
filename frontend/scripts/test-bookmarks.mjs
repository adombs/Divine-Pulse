import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_BOOKMARKS, bookmarkEntries, relabel, toggleBookmark } from "../src/bookmarks.ts";

test("a star bookmarks a row, in time order, and a second click removes it", () => {
  let list = toggleBookmark([], { key: "r40", t: 90 });
  list = toggleBookmark(list, { key: "r12", t: 30 });
  assert.deepEqual(list.map((b) => b.key), ["r12", "r40"]);
  assert.equal(list[0].label, "");
  assert.deepEqual(toggleBookmark(list, { key: "r12", t: 30 }).map((b) => b.key), ["r40"]);
});

test("no more than the most a battle keeps", () => {
  const full = Array.from({ length: MAX_BOOKMARKS }, (_, i) => ({ key: `r${i}`, t: i, label: "" }));
  assert.equal(toggleBookmark(full, { key: "new", t: 1 }).length, MAX_BOOKMARKS);
});

test("labels are tidied and cut short", () => {
  const list = [{ key: "a", t: 1, label: "" }, { key: "b", t: 2, label: "keep" }];
  assert.deepEqual(relabel(list, "a", "  the crit   that saved Hilda "), [{ key: "a", t: 1, label: "the crit that saved Hilda" }, list[1]]);
  assert.equal(relabel(list, "a", "x".repeat(200))[0].label.length, 80);
});

test("History lists bookmarks battle by battle; a row that is gone is kept without text", () => {
  const battle = (id, started_at, bookmarks, active = false) => ({ id, started_at, bookmarks, active });
  const battles = [
    battle("late", "2026-02-01T00:00:00Z", [{ key: "x", t: 5, label: "" }]),
    battle("early", "2026-01-01T00:00:00Z", [{ key: "r1", t: 1, label: "First" }, { key: "gone", t: 2, label: "" }]),
    battle("none", "2026-01-15T00:00:00Z", []),
    battle("live", "2026-03-01T00:00:00Z", [{ key: "y", t: 1, label: "" }], true),
  ];
  const rows = { early: [{ key: "r1", text: "Byleth attacked", turn: 2 }], late: [{ key: "x", text: "Level up", turn: null }] };
  const entries = bookmarkEntries(battles, (b) => rows[b.id] ?? []);
  assert.deepEqual(entries.map((e) => [e.battle.id, e.bookmark.key, e.text, e.turn]), [
    ["early", "r1", "Byleth attacked", 2],
    ["early", "gone", null, null],
    ["late", "x", "Level up", null],
  ]);
});

test("a battle shows the bookmarks last saved this session, not the ones it was loaded with", async () => {
  const { currentBookmarks, rememberBookmarks } = await import("../src/bookmarks.ts");
  const loaded = { id: "kept", bookmarks: [{ key: "old", t: 1, label: "" }] };
  assert.deepEqual(currentBookmarks(loaded).map((b) => b.key), ["old"]);
  rememberBookmarks("kept", []);
  assert.deepEqual(currentBookmarks(loaded), []);
  assert.deepEqual(currentBookmarks({ id: "older" }), []);
});
