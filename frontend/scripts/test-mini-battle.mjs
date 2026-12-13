import { test } from "node:test";
import assert from "node:assert/strict";
import { currentPhase, isMiniWindow, miniView, MINI_LOG_ROWS } from "../src/miniBattle.ts";

const unit = (key, extra = {}) => ({ key, name: key, hp: 20, now: { hp: 30 }, on_map: true, ...extra });
const battle = (extra = {}) => ({
  turn: 3, divine_pulse_charges: 2, divine_pulses: 1, units: [], log: [], map_steps: [], outlook: null, ...extra,
});

test("the mini window is the page opened with ?mini", () => {
  assert.equal(isMiniWindow("?mini=1&launch=5"), true);
  assert.equal(isMiniWindow("?launch=5"), false);
  assert.equal(isMiniWindow(""), false);
});

test("the phase comes from the last replay step, else the last log row naming one", () => {
  assert.equal(currentPhase(battle({ map_steps: [{ phase: 0 }, { phase: 1 }] })), "Enemy Phase");
  assert.equal(currentPhase(battle({ log: [{ phase: 0 }, { phase: 2 }, { phase: null }] })), "Other Phase");
  assert.equal(currentPhase(battle()), null);
});

test("units at risk lead, most at risk first; the fallen and those who left come last; adjutants aren't listed", () => {
  const view = miniView(battle({
    units: [unit("a"), unit("b", { hp: 0 }), unit("c"), unit("d"), unit("e", { on_map: false }), unit("f", { adjutant_of: "a" })],
    outlook: { chance: 0.8, confidence: "high", factors: [], at_risk: [{ key: "d", level: "danger" }, { key: "c", level: "exposed" }] },
  }));
  assert.deepEqual(view.units.map((u) => u.unit.key), ["d", "c", "a", "b", "e"]);
  assert.equal(view.units[0].risk.level, "danger");
  assert.equal(view.units[2].risk, undefined);
});

test("the last few log rows, newest first, with the turn and Divine Pulse charges", () => {
  const log = Array.from({ length: 7 }, (_, i) => ({ t: i, text: `row ${i}` }));
  const view = miniView(battle({ log }));
  assert.equal(view.log.length, MINI_LOG_ROWS);
  assert.equal(view.log[0].text, "row 6");
  assert.equal(view.turn, 3);
  assert.equal(view.charges, 2);
  assert.equal(view.pulsesUsed, 1);
});
