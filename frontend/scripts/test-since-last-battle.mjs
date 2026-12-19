import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { sinceLastBattle, describeSince, lastBattleWithRoster } = await vite.ssrLoadModule("/src/components/character/sinceLastBattle.ts");

const values = (over = {}) => ({ hp: 30, mv: 4, str: 10, mag: 5, dex: 8, spd: 9, lck: 6, def: 7, res: 4, cha: 8, ...over });
const item = (name, kind = "weapon") => ({ id: 1, name, kind, uses: 20, full: 40 });
const unit = (over = {}) => ({
  key: "felix", name: "Felix", class_name: "Fighter",
  base_values: values(),
  skills: { sword: { rank: "C", exp: 0 }, authority: { rank: "D", exp: 0 } },
  mastered_classes: ["Noble"],
  inventory: [item("Iron Axe"), item("Vulnerary", "item"), item("Fire", "spell")],
  ...over,
});
const battle = (snapshot, units = [], extra = {}) => ({
  id: "b1", started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T10:30:00Z", active: false,
  roster_snapshot: snapshot, units, ...extra,
});
const fought = (start, now) => ({ key: "felix", name: "Felix", class_name: "Fighter", start: values(start), now: values(now) });

test("a monastery week: ranks, a stat booster, items gained and gone", () => {
  const was = unit();
  const now = unit({
    base_values: values({ str: 13, hp: 32 }),
    skills: { sword: { rank: "C+", exp: 0 }, authority: { rank: "D+", exp: 0 } },
    inventory: [item("Steel Sword"), item("Vulnerary", "item"), item("Vulnerary", "item"), item("Fire", "spell")],
  });
  // The battle gave Str +1 and HP +2 in level-ups; the rest (Str +2) came from outside it.
  const b = battle({ felix: was }, [fought({ str: 10, hp: 30 }, { str: 11, hp: 32 })]);
  const s = sinceLastBattle(now, b);
  assert.deepEqual(s.skills.map((r) => [r.skill, r.from, r.to]), [["sword", "C", "C+"], ["authority", "D", "D+"]]);
  assert.deepEqual(s.outside, [{ key: "str", delta: 2 }]);
  assert.deepEqual(s.gained, ["Steel Sword", "Vulnerary"]);
  assert.deepEqual(s.gone, ["Iron Axe"]);
  assert.deepEqual(describeSince(s), ["Sword C → C+, Authority D → D+", "Str +2 outside battle", "new: Steel Sword, Vulnerary", "gone: Iron Axe"]);
});

test("a class change and a new mastery; base values moved by the class aren't shown as stat changes", () => {
  const now = unit({ class_name: "Mercenary", mastered_classes: ["Noble", "Fighter"], base_values: values({ str: 12, spd: 11 }) });
  const s = sinceLastBattle(now, battle({ felix: unit() }));
  assert.deepEqual(s.cls, { from: "Fighter", to: "Mercenary" });
  assert.deepEqual(s.mastered, ["Fighter"]);
  assert.deepEqual(s.outside, []);
  assert.deepEqual(describeSince(s), ["class Fighter → Mercenary", "mastered Fighter"]);
});

test("a unit who joined since, nothing changed, and a battle without a roster", () => {
  assert.deepEqual(describeSince(sinceLastBattle(unit(), battle({ ashe: unit({ key: "ashe" }) }))), ["Joined the army"]);
  assert.equal(sinceLastBattle(unit(), battle({ felix: unit() })), null);
  assert.equal(sinceLastBattle(unit({ class_name: "Mercenary" }), battle(null)), null);
  assert.equal(sinceLastBattle(unit(), null), null);
});

test("unread fields compare as nothing: no skills, inventory or masteries read on either side", () => {
  const was = unit({ skills: undefined, inventory: undefined, mastered_classes: null });
  const now = unit({ skills: { sword: { rank: "B", exp: 0 } }, inventory: [item("Silver Sword")], mastered_classes: ["Noble", "Myrmidon"] });
  assert.equal(sinceLastBattle(now, battle({ felix: was })), null);
});

test("the last battle is the newest finished one, and only when it kept the roster", () => {
  const old = battle({ felix: unit() }, [], { id: "old", started_at: "2026-01-01T10:00:00Z" });
  const recent = battle(null, [], { id: "recent", started_at: "2026-01-02T10:00:00Z" });
  const live = battle({ felix: unit() }, [], { id: "live", started_at: "2026-01-03T10:00:00Z", ended_at: null, active: true });
  assert.equal(lastBattleWithRoster([old, live])?.id, "old");
  assert.equal(lastBattleWithRoster([old, recent, live]), null);
  assert.equal(lastBattleWithRoster([]), null);
});

test("a rank or stat that went down is a misread, not a change", () => {
  const now = unit({ skills: { sword: { rank: "E+", exp: 0 }, authority: { rank: "D", exp: 0 } }, base_values: values({ mag: 3 }) });
  assert.equal(sinceLastBattle(now, battle({ felix: unit() })), null);
});
