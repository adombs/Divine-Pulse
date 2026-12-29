import test from "node:test";
import assert from "node:assert/strict";
import { brokeDetail, brokeLabel, brokenByBattle, canCheck, checkRules, checkSummary, isLord, lowManLimit, withBattle } from "../src/ruleCheck.ts";

const r = (name, description = "") => ({ name, description });
const unit = (key, extra = {}) => ({ key, name: key[0].toUpperCase() + key.slice(1), on_map: true, ...extra });
const battle = (id, day, extra = {}) => ({
  id, started_at: `2026-01-${String(day).padStart(2, "0")}T10:00:00Z`, units: [unit("byleth")], events: [], divine_pulses: 0, scenario: 1, ...extra,
});
const describe = (b) => ({ title: `Battle ${b.id}`, kind: b.kindForTest ?? "mission" });
const rosterUnit = (name, death = null, personal_ability = "") => ({ key: name.toLowerCase(), name, personal_ability, death });
const death = (battle_id) => ({ battle_id, battle_name: "", scenario: 1, turn: 2, step: 3, t: 4, by: null, manual: false, at: "" });

test("only suggested rules are checked, matched like duplicates", () => {
  assert.ok(canCheck(r("no divine-pulse")));
  assert.ok(canCheck(r("LOW MAN")));
  assert.ok(!canCheck(r("No Lance users")));
  const [own] = checkRules([r("No Lance users")], [battle("a", 1)], [], describe);
  assert.deepEqual(own, { state: "unchecked" });
});

test("No Divine Pulse: the battles where time was turned back", () => {
  const battles = [battle("a", 1), battle("b", 2, { divine_pulses: 2 }), battle("c", 3, { events: [{ kind: "divine_pulse" }] })];
  const [check] = checkRules([r("No Divine Pulse")], battles, [], describe);
  assert.equal(check.state, "broken");
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["b", "2 Divine Pulses"], ["c", "1 Divine Pulse"]]);
  assert.match(check.looked, /3 battles/);
  assert.equal(checkRules([r("No Divine Pulse")], [battle("a", 1)], [], describe)[0].state, "kept");
});

test("No auxiliary battles: the DLC's extra auxiliary battles break it, Cindered Shadows doesn't", () => {
  const battles = [80, 81, 85, 86].map((scenario, i) => battle(`s${scenario}`, i + 1, { scenario, kindForTest: scenario === 80 ? "auxiliary" : "dlc" }));
  const quest = battle("q", 9, { scenario: 82, kindForTest: "quest" });
  const [check] = checkRules([r("No auxiliary battles")], [...battles, quest], [], describe);
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [
    ["s80", "an auxiliary battle"], ["s81", "an auxiliary battle"], ["s85", "an auxiliary battle"], ["q", "a quest battle"],
  ]);
});

test("No auxiliary battles: auxiliary and quest battles break it, others don't", () => {
  const battles = [battle("a", 1, { kindForTest: "paralogue" }), battle("b", 2, { kindForTest: "auxiliary" }), battle("c", 3, { kindForTest: "quest" }), battle("d", 4, { kindForTest: "dlc" }), battle("e", 5, { kindForTest: null })];
  const [check] = checkRules([r("No auxiliary battles")], battles, [], describe);
  assert.deepEqual(check.battles.map((b) => b.id), ["b", "c"]);
});

test("No battalions: only a recorded battalion on a deployed army unit counts", () => {
  const battles = [
    battle("a", 1, { units: [unit("byleth", { battalion: "" }), unit("felix", { battalion: null })] }),
    battle("b", 2, { units: [unit("byleth", { battalion: "Some Company" }), unit("guest", { battalion: "Theirs", guest: true })] }),
    battle("c", 3, { units: [unit("byleth"), unit("ashe", { battalion: "Mine", adjutant_of: "byleth" })] }),
  ];
  const [check] = checkRules([r("No battalions")], battles, [], describe);
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["b", "Byleth led a battalion"]]);
});

test("Low man: deployed army units over the limit, adjutants and guests aside", () => {
  assert.equal(lowManLimit(r("Low man", "Deploy at most six units in any battle.")), 6);
  assert.equal(lowManLimit(r("Low man", "At most 4 units")), 4);
  assert.equal(lowManLimit(r("Low man", "three units")), 3);
  assert.equal(lowManLimit(r("Low man")), 6);
  // The limit, not whichever number comes first or is written as a digit.
  assert.equal(lowManLimit(r("Low man", "Deploy at most six units, with 1 adjutant.")), 6);
  assert.equal(lowManLimit(r("Low man", "From Part 2 on, at most 8 units")), 8);
  assert.equal(lowManLimit(r("Low man", "No one else joins: deploy only five")), 5);
  assert.equal(lowManLimit(r("Four-man army", "No recruits before chapter 6")), 4);
  assert.equal(lowManLimit(r("Low man", "Max 3")), 3);
  assert.equal(lowManLimit(r("Low man 7")), 7);
  const team = (n) => Array.from({ length: n }, (_, i) => unit(`u${i}`));
  const battles = [
    battle("a", 1, { units: team(6) }),
    battle("b", 2, { units: [...team(6), unit("extra", { adjutant_of: "u0" }), unit("ally", { guest: true })] }),
    battle("c", 3, { units: team(7) }),
  ];
  const [check] = checkRules([r("Low man", "Deploy at most six units in any battle.")], battles, [], describe);
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["c", "7 units deployed (at most 6)"]]);
  assert.deepEqual(checkRules([r("Low man", "At most 3")], battles, [], describe)[0].battles.map((b) => b.id), ["a", "b", "c"]);
});

test("Lord can't fall: Byleth or a house leader dying in a recorded battle", () => {
  assert.ok(isLord({ name: "Edelgard", personal_ability: "" }));
  assert.ok(isLord({ name: "Rowan", personal_ability: "Professor's Guidance" }));
  assert.ok(!isLord({ name: "Felix", personal_ability: "" }));
  const battles = [battle("a", 1), battle("b", 2)];
  const units = [rosterUnit("Felix", death("a")), rosterUnit("Dimitri", death("b")), rosterUnit("Claude", death("gone"))];
  const [check] = checkRules([r("Lord can't fall")], battles, units, describe);
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["b", "Dimitri fell"]]);
});

test("Nuzlocke: a fallen unit fighting in a later battle", () => {
  const battles = [
    battle("c", 3, { units: [unit("byleth"), unit("felix")] }),
    battle("a", 1, { units: [unit("byleth"), unit("felix")] }),
    battle("b", 2, { units: [unit("byleth")] }),
  ];
  const units = [rosterUnit("Felix", death("a"))];
  const [check] = checkRules([r("Nuzlocke")], battles, units, describe);
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["c", "Felix fought after falling"]]);
  assert.match(check.looked, /not recruits/);
});

test("No flying classes: a deployed unit in a flying class, unchecked without class data", () => {
  const types = (name) => ({ "pegasus knight": ["Flying"], "wyvern rider": ["Cavalry", "Flying"], myrmidon: ["Infantry"] })[name.toLowerCase()];
  const battles = [
    battle("a", 1, { units: [unit("byleth", { class_name: "Myrmidon" }), unit("ingrid", { class_name: "Pegasus Knight", adjutant_of: "byleth" })] }),
    battle("b", 2, { units: [unit("byleth", { class_name: "Myrmidon" }), unit("seteth", { class_name: "Wyvern Rider", guest: true })] }),
    battle("c", 3, { units: [unit("ingrid", { class_name: "Pegasus Knight" }), unit("felix", { class_name: "Unknown" })] }),
  ];
  const [check] = checkRules([r("No flying classes")], battles, [], describe, { classTypes: types });
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["c", "Ingrid as Pegasus Knight"]]);
  assert.deepEqual(checkRules([r("No flying classes")], battles, [], describe)[0], { state: "unchecked" });
});

test("House only: a deployed student of another house, faculty and unknowns aside", () => {
  const houses = { byleth: "Professor", dimitri: "Blue Lions", ashe: "Blue Lions", felix: "Blue Lions", lysithea: "Golden Deer", manuela: "Church of Seiros", yuri: "Ashen Wolves" };
  const houseOf = (u) => houses[u.key];
  const battles = [
    battle("a", 1, { units: [unit("byleth"), unit("dimitri"), unit("ashe"), unit("manuela")] }),
    battle("b", 2, { units: [unit("byleth"), unit("lysithea"), unit("someone")] }),
    battle("c", 3, { units: [unit("felix"), unit("yuri"), unit("lysithea", { guest: true })] }),
  ];
  const [check] = checkRules([r("House only")], battles, [], describe, { houseOf, runHouse: "Blue Lions" });
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["b", "Lysithea from another house"], ["c", "Yuri from another house"]]);
  // No route: the house leader deployed first names the house.
  assert.deepEqual(checkRules([r("House only")], battles, [], describe, { houseOf })[0].battles.map((b) => b.id), ["b", "c"]);
  // Neither a route nor a leader, or no house data: not checked.
  assert.equal(checkRules([r("House only")], [battles[1]], [], describe, { houseOf })[0].state, "unchecked");
  assert.equal(checkRules([r("House only")], battles, [], describe, { runHouse: "Blue Lions" })[0].state, "unchecked");
});

test("Byleth solo: anyone else deployed, house leaders, adjutants and guests aside", () => {
  const battles = [
    battle("a", 1, { units: [unit("byleth"), unit("ally", { guest: true }), unit("ashe", { adjutant_of: "byleth" })] }),
    battle("b", 2, { units: [unit("byleth"), unit("dimitri", { name: "Dimitri" })] }),
    battle("c", 3, { units: [unit("teacher", { name: "Teach" }), unit("felix"), unit("ingrid")] }),
  ];
  // "Teach" is Byleth renamed: the roster's Professor ability says so.
  const roster = [rosterUnit("Teach", null, "Professor's Guidance"), rosterUnit("Felix")];
  roster[0].key = "teacher";
  const [check] = checkRules([r("Byleth solo")], battles, roster, describe);
  assert.equal(check.state, "broken");
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [["c", "Felix, Ingrid deployed"]]);
  assert.match(check.looked, /house leaders aside/);
  assert.equal(checkRules([r("byleth-solo")], battles.slice(0, 2), roster, describe)[0].state, "kept");
});

test("the summary counts broken rules, else the checked ones kept", () => {
  assert.equal(checkSummary([{ state: "unchecked" }]), "");
  assert.equal(checkSummary([{ state: "kept", looked: "" }, { state: "unchecked" }]), "The checked rule is kept");
  assert.equal(checkSummary([{ state: "kept", looked: "" }, { state: "kept", looked: "" }]), "All 2 checked rules kept");
  assert.equal(checkSummary([{ state: "broken", looked: "", battles: [] }, { state: "kept", looked: "" }]), "1 rule broken");
});

test("each battle lists the rules it broke, in the ruleset's order", () => {
  const rules = [r("No Divine Pulse"), r("No Lance users"), r("Low man", "At most 1 unit")];
  const battles = [
    battle("a", 1),
    battle("b", 2, { divine_pulses: 1, units: [unit("byleth"), unit("felix")] }),
    battle("c", 3, { units: [unit("byleth"), unit("ashe")] }),
  ];
  const broke = brokenByBattle(rules, checkRules(rules, battles, [], describe));
  assert.equal(broke.has("a"), false);
  assert.deepEqual(broke.get("b"), [{ rule: "No Divine Pulse", why: "1 Divine Pulse" }, { rule: "Low man", why: "2 units deployed (at most 1)" }]);
  assert.deepEqual(broke.get("c"), [{ rule: "Low man", why: "2 units deployed (at most 1)" }]);
});

test("a battle's mark: one rule by name, several by count, each with what broke it", () => {
  const one = [{ rule: "No Divine Pulse", why: "1 Divine Pulse" }];
  const two = [...one, { rule: "Low man", why: "8 units deployed (at most 6)" }];
  assert.equal(brokeLabel(one), "Broke No Divine Pulse");
  assert.equal(brokeLabel(two), "Broke 2 rules");
  assert.equal(brokeDetail(two), "Broke No Divine Pulse: 1 Divine Pulse; Broke Low man: 8 units deployed (at most 6)");
});

test("the Battle page judges the battle as shown: its stored copy replaced, or a battle in progress added", () => {
  const stored = [battle("a", 1), battle("b", 2)];
  const now = battle("b", 2, { divine_pulses: 1 });
  assert.deepEqual(withBattle(stored, now).map((b) => [b.id, b.divine_pulses]), [["a", 0], ["b", 1]]);
  const live = battle("c", 3, { divine_pulses: 2 });
  assert.deepEqual(withBattle(stored, live).map((b) => b.id), ["a", "b", "c"]);
  const broke = brokenByBattle([r("No Divine Pulse")], checkRules([r("No Divine Pulse")], withBattle(stored, live), [], describe));
  assert.equal(brokeLabel(broke.get("c")), "Broke No Divine Pulse");
  assert.equal(stored.length, 2);
});

test("a rule of the player's own is checked by the check it picked", () => {
  const own = { ...r("Max four units", "Four on the map at most"), check: "low-man" };
  const crowded = battle("a", 1, { units: ["byleth", "a", "b", "c", "d"].map((k) => unit(k)) });
  const [check] = checkRules([own], [crowded], [], describe);
  assert.equal(check.state, "broken");
  assert.equal(check.battles[0].why, "5 units deployed (at most 4)");
  assert.ok(canCheck(own));
  // "none" leaves even a suggested rule unchecked.
  const off = { ...r("No Divine Pulse"), check: "none" };
  assert.ok(!canCheck(off));
  assert.deepEqual(checkRules([off], [battle("b", 2, { divine_pulses: 1 })], [], describe)[0], { state: "unchecked" });
});

test("No reclassing: a deployed unit outside the line of its first trained class", () => {
  const at = (key, class_name, extra = {}) => unit(key, { class_name, ...extra });
  const battles = [
    battle("a", 1, { units: [at("felix", "Noble"), at("ingrid", "Noble"), at("raph", "Commoner")] }),
    battle("b", 2, { units: [at("felix", "Myrmidon"), at("ingrid", "Soldier"), at("raph", "Fighter")] }),
    battle("c", 3, { units: [at("felix", "Mercenary"), at("ingrid", "Pegasus Knight"), at("raph", "Archer")] }),
    battle("d", 4, { units: [at("felix", "Hero"), at("ingrid", "Monk"), at("raph", "War Master"), at("dimitri", "High Lord")] }),
    battle("e", 5, { units: [at("felix", "Swordmaster"), at("ingrid", "Monk", { adjutant_of: "felix" }), at("raph", "Mage", { guest: true })] }),
    battle("f", 6, { units: [at("ingrid", "Falcon Knight"), at("raph", "Mage")] }),
  ];
  const [check] = checkRules([r("No reclassing")], battles, [], describe);
  assert.equal(check.state, "broken");
  // Myrmidon to Mercenary, Hero and Swordmaster keeps to swords; Fighter takes axes, bows and gauntlets. An adjutant or
  // a guest doesn't count, and the lords' classes are no line.
  assert.deepEqual(check.battles.map((b) => [b.id, b.why]), [
    ["d", "Ingrid as Monk (started as Soldier)"],
    ["f", "Raph as Mage (started as Fighter)"],
  ]);
  assert.match(check.looked, /first trained class/);
  assert.equal(checkRules([r("No reclassing")], battles.slice(0, 3), [], describe)[0].state, "kept");
});

test("every class a player can take has a line or is listed as none", async () => {
  const { CLASS_LINES, NO_LINE } = await import("../src/reference/classLines.ts");
  // The game's playable classes (its class list, ENG names), checked by hand when the table was written.
  const playable = ["Noble", "Commoner", "Myrmidon", "Soldier", "Fighter", "Monk", "Lord", "Mercenary", "Thief", "Armored Knight", "Cavalier", "Brigand", "Archer", "Brawler", "Mage", "Dark Mage", "Priest", "Barbarossa", "Hero", "Swordmaster", "Assassin", "Fortress Knight", "Paladin", "Pegasus Knight", "Wyvern Rider", "Warrior", "Sniper", "Grappler", "Warlock", "Dark Bishop", "Bishop", "Falcon Knight", "Wyvern Lord", "Mortal Savant", "Great Knight", "Bow Knight", "Dark Knight", "Holy Knight", "War Master", "Gremory", "Emperor", "Agastya", "Enlightened One", "Dancer", "Great Lord", "King of Liberation", "Saint", "Flame Emperor", "Ruffian", "Archbishop", "Armored Lord", "High Lord", "Wyvern Master", "Death Knight", "Trickster", "War Monk", "War Cleric", "Dark Flier", "Valkyrie", "Verrat"];
  for (const name of playable) assert.ok((name in CLASS_LINES) !== NO_LINE.has(name), `${name}: exactly one of a line or none`);
  for (const name of Object.keys(CLASS_LINES)) assert.ok(!NO_LINE.has(name), name);
});
