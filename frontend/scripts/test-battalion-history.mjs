import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { battalionHistory, enduranceSummary, lowEndurance, withEnduranceNow } = await vite.ssrLoadModule("/src/components/battle/battalionHistory.ts");

const unit = (key, battalion, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), battalion, ...extra });
let n = 0;
const battle = (units, extra = {}) => {
  n += 1;
  const day = String(n).padStart(2, "0");
  return { id: `b${n}`, started_at: `2026-01-${day}T10:00:00Z`, ended_at: `2026-01-${day}T10:30:00Z`, active: false, units, ...extra };
};

test("each battalion battle by battle: leaders, level, endurance, replenishing", () => {
  n = 0;
  const merc = (key, exp, endurance, gambits = 1) => unit(key, "Leicester Mercenaries", { battalion_id: 7, battalion_exp: exp, battalion_endurance: endurance, gambit_uses: gambits });
  const battles = [
    battle([merc("hilda", 40, 20), unit("raph", "Brigands", { battalion_endurance: 10 })]),
    battle([merc("hilda", 120, 8), unit("raph", "")]),
    battle([merc("claude", 340, 20)]),
    battle([merc("claude", 350, 5)], { active: true, ended_at: null }),
    battle([unit("hilda", null), unit("ghost", "Knights", { guest: true })]),
  ];
  const [mercs, brigands] = battalionHistory(battles);
  assert.equal(mercs.name, "Leicester Mercenaries");
  assert.equal(mercs.points.length, 3);
  assert.deepEqual(mercs.leaders, ["Hilda", "Claude"]);
  assert.deepEqual(mercs.leaderKeys, ["hilda", "claude"]);
  assert.deepEqual(mercs.points.map((p) => [p.level, p.endurance, p.replenished]), [[1, 20, false], [2, 8, false], [4, 20, true]]);
  assert.equal(mercs.level, 4);
  assert.equal(mercs.levelExp, 40);
  assert.equal(mercs.cap, null);
  assert.equal(mercs.endurance, 20);
  assert.equal(brigands.points.length, 1);
  assert.equal(brigands.level, null);
  assert.equal(battalionHistory(battles).length, 2);
});

test("the level cap, and low endurance against the full endurance", () => {
  n = 0;
  const at = (exp) => battalionHistory([battle([unit("a", "B", { battalion_exp: exp, battalion_endurance: 6 })])])[0];
  assert.equal(at(380).cap, "close");
  assert.equal(at(400).cap, "max");
  assert.equal(at(300).cap, null);
  assert.equal(lowEndurance(at(300), 20), true);
  assert.equal(lowEndurance(at(300), 20, 25), false);
  assert.equal(lowEndurance(at(300), undefined), false);
});

test("the same name with different IDs are different battalions; without an ID the name tells them apart", () => {
  n = 0;
  const runs = battalionHistory([battle([unit("a", "Knights", { battalion_id: 1 }), unit("b", "Knights", { battalion_id: 2 }), unit("c", "Archers")])]);
  assert.deepEqual(runs.map((r) => r.key).sort(), ["id:1", "id:2", "name:Archers"]);
});

test("endurance now is the roster's when a living unit leads the battalion, or what its last battle left", () => {
  n = 0;
  const runs = battalionHistory([battle([unit("hilda", "Mercs", { battalion_id: 3, battalion_endurance: 4 })])]);
  const now = (...roster) => withEnduranceNow(runs, roster)[0].endurance;
  assert.equal(now(unit("hilda", "Mercs", { battalion_id: 3, battalion_endurance: 30 })), 30);
  assert.equal(now(unit("claude", "Mercs", { battalion_id: 3, battalion_endurance: 30 })), 30);
  assert.equal(now(unit("hilda", "Mercs", { battalion_id: 8, battalion_endurance: 30 })), 4);
  assert.equal(now(unit("hilda", "Mercs", { battalion_id: 3, battalion_endurance: 30, death: { manual: true } })), 4);
  assert.equal(now(unit("hilda", "Mercs", { battalion_id: 3, battalion_endurance: null })), 4);
  assert.equal(now(), 4);
  assert.equal(runs[0].endurance, 4);
});

test("an endurance chart in a sentence: first to last, the lowest below the end, and replenishing", () => {
  n = 0;
  const merc = (key, endurance) => unit(key, "Mercs", { battalion_id: 3, battalion_endurance: endurance });
  const [run] = battalionHistory([battle([merc("hilda", 20)]), battle([merc("hilda", 4)]), battle([merc("hilda", 30)]), battle([merc("hilda", 9)])]);
  assert.equal(enduranceSummary(run, 30), "Endurance over 4 battles: 20 to 9 of 30, lowest 4, replenished once.");
  const [plain] = battalionHistory([battle([merc("hilda", 20)]), battle([merc("hilda", 12)])]);
  assert.equal(enduranceSummary(plain, undefined), "Endurance over 2 battles: 20 to 12.");
  const [unread] = battalionHistory([battle([unit("hilda", "Mercs")])]);
  assert.equal(enduranceSummary(unread, 30), "Endurance over 1 battle: not read.");
});

test("replenished is told from the endurance it began with, even when it ends the battle lower", () => {
  n = 0;
  const at = (endurance, start, extra = {}) => battle([unit("hilda", "Mercs", { battalion_id: 3, battalion_endurance: endurance })],
    start === undefined ? {} : { roster_snapshot: { hilda: { key: "hilda", battalion: "Mercs", battalion_id: 3, battalion_endurance: start, ...extra } } });
  const marks = (battles) => battalionHistory(battles)[0].points.map((p) => p.replenished);
  assert.deepEqual(marks([at(5, 20), at(3, 30), at(2, 3)]), [false, true, false]);
  // Without a kept roster, or with another battalion in it, only the ends can tell.
  assert.deepEqual(marks([at(5), at(3), at(9)]), [false, false, true]);
  assert.deepEqual(marks([at(5, 20), at(3, 30, { battalion_id: 8, battalion: "Knights" })]), [false, false]);
  // A battle that didn't read it doesn't hide what came before.
  assert.deepEqual(marks([at(5, 20), at(null), at(3, 30)]), [false, false, true]);
});
