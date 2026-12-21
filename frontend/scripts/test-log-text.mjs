import test from "node:test";
import assert from "node:assert/strict";
import { logAsText, openTurn } from "../src/components/battle/logText.ts";

const row = (turn, kind, text, extra = {}) => ({ turn, kind, text, heading: kind === "phase" || kind === "turn", branch: 0, ...extra });
const ROWS = [
  row(1, "phase", "Fight!", { beat: 0 }),
  row(1, "attack", "Ignatz's attack dealt 31 damage to Kingdom Soldier 8. Kingdom Soldier 8 hit back for 9.", { beat: 1 }),
  row(1, "defeat", "Ignatz killed Kingdom Soldier 8.", { beat: 2 }),
  row(1, "phase", "Began enemy phase.", { beat: 3 }),
  row(1, "phase", "Began ally phase.", { beat: 4 }),
  row(2, "turn", "Turn 2 began"),
  row(2, "phase", "Turn 2: Began player phase.", { beat: 5 }),
  row(2, "move", "Hilda moved.", { beat: 6, undoneBy: 0 }),
  row(2, "fell", "Leonie fell to Archer 3.", { beat: 7 }),
];

test("plain text: a heading per turn, phases that have rows, one line per row", () => {
  assert.equal(logAsText(ROWS, "text", { title: "Battle of the Eagle and Lion" }), [
    "Battle of the Eagle and Lion",
    "",
    "Turn 1",
    "",
    "Fight!:",
    "  Ignatz's attack dealt 31 damage to Kingdom Soldier 8. Kingdom Soldier 8 hit back for 9.",
    "  Ignatz killed Kingdom Soldier 8.",
    "",
    "Turn 2",
    "",
    "Player phase:",
    "  Hilda moved. (undone by Divine Pulse)",
    "  Leonie fell to Archer 3.",
    "",
  ].join("\n"));
});

test("Markdown: headings, a list, and undone rows struck through", () => {
  const md = logAsText(ROWS, "markdown", { title: "Chapter 3" });
  assert.match(md, /^# Chapter 3\n\n## Turn 1\n\n### Fight!\n- Ignatz's attack/);
  assert.match(md, /### Player phase\n- ~~Hilda moved\.~~ \(undone by Divine Pulse\)\n- Leonie fell to Archer 3\.\n$/);
  assert.doesNotMatch(md, /Enemy phase|Turn 2 began/);
});

test("one turn only", () => {
  const one = logAsText(ROWS, "text", { turn: 2 });
  assert.ok(one.startsWith("Turn 2\n"));
  assert.doesNotMatch(one, /Ignatz/);
});

test("the open turn is the replay's row's, else the last one logged", () => {
  assert.equal(openTurn(ROWS, 2), 1);
  assert.equal(openTurn(ROWS, null), 2);
  assert.equal(openTurn(ROWS, 99), 2);
  assert.equal(openTurn([], null), null);
});

test("rows from older lists count as undone by their timeline", () => {
  const text = logAsText([row(1, "move", "Byleth moved.", { branch: 2 })], "text");
  assert.match(text, /Byleth moved\. \(undone by Divine Pulse\)/);
});

test("a turn with no rows has no heading, and a turn played again after Divine Pulse says so", () => {
  const rows = [
    row(5, "phase", "Turn 5: Began player phase."),
    row(5, "attack", "Hilda's attack dealt 3 damage to Thief 1.", { undoneBy: 0, beat: 1 }),
    row(6, "phase", "Turn 6: Began player phase."),
    row(5, "pulse", "Divine Pulse 1: back to turn 5", { beat: 2 }),
    row(5, "attack", "Hilda's attack dealt 3 damage to Thief 1.", { beat: 3 }),
  ];
  const text = logAsText(rows, "text");
  assert.doesNotMatch(text, /Turn 6/);
  assert.equal(text.match(/^Turn 5/gm).length, 1);
  const again = logAsText([...rows.slice(0, 2), row(6, "move", "Claude moved."), ...rows.slice(3)], "text");
  assert.match(again, /^Turn 6$/m);
  assert.match(again, /^Turn 5 \(again, after Divine Pulse\)$/m);
});
