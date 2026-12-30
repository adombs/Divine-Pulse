import assert from "node:assert/strict";
import { isStoryClass, matchNames, nameParts } from "../src/reference/links.ts";
assert.deepEqual(matchNames("Crest of Fraldarius and Aegis Shield; Aegis Shields", ["Aegis", "Aegis Shield", "Crest of Fraldarius"]).map((m) => m.name), ["Crest of Fraldarius", "Aegis Shield", "Aegis"]);
assert.deepEqual(matchNames("fireball Fire! wildfire", ["Fire"]).map((m) => m.name), ["Fire"]);
assert.deepEqual(matchNames("nothing", []), []);
assert.equal(isStoryClass("Barbarossa"), true);
assert.equal(isStoryClass("Dancer"), false);
assert.deepEqual(matchNames("Crest of Blaiddyd's might; (Dark Aegis Shield)", ["Crest of Blaiddyd", "Aegis Shield", "Dark Aegis Shield"]).map((m) => [m.start, m.name]), [[0, "Crest of Blaiddyd"], [28, "Dark Aegis Shield"]]);
assert.deepEqual(matchNames("RALLY Spd+4 firewall", ["Rally Spd+4", "Fire"]).map((m) => m.name), ["Rally Spd+4"]);
assert.deepEqual(matchNames("Lord Lordly Lords", ["Lord"]).map((m) => m.start), [0]);
assert.deepEqual(matchNames("Hero's Relic", ["Hero's Relic", "Hero"]).map((m) => m.name), ["Hero's Relic"]);
assert.ok(isStoryClass("Emperor") && isStoryClass("Armored Lord") && !isStoryClass("Dark Bishop"));
console.log("link matcher tests passed");
assert.deepEqual(matchNames("A Hero's Relic. The Hero class.", ["Hero"]).map((m) => m.start), [20]);
assert.deepEqual(nameParts("Battle started (Byleth, Lysithea Von Ordelia); 20 others", ["Byleth", "Lysithea Von Ordelia"]), [
  { text: "Battle started (" }, { text: "Byleth", name: "Byleth" }, { text: ", " }, { text: "Lysithea Von Ordelia", name: "Lysithea Von Ordelia" }, { text: "); 20 others" },
]);
assert.deepEqual(nameParts("no names", ["Byleth"]), [{ text: "no names" }]);
{
  const { tierRank } = await import("../src/reference/links.ts");
  const classes = [
    { name: "Dancer", tier: "Advanced" }, { name: "Wyvern Lord", tier: "Master" }, { name: "Enlightened One", tier: "Unique" },
    { name: "Pegasus Knight", tier: "Intermediate" }, { name: "Archer", tier: "Intermediate" }, { name: "Commoner", tier: "Unique" },
    { name: "Assassin", tier: "Advanced" }, { name: "Trickster", tier: "DLC" }, { name: "Myrmidon", tier: "Beginner" },
  ];
  const sorted = classes.sort((a, b) => tierRank(a) - tierRank(b) || a.name.localeCompare(b.name)).map((c) => c.name);
  assert.deepEqual(sorted, ["Commoner", "Myrmidon", "Archer", "Pegasus Knight", "Assassin", "Dancer", "Wyvern Lord", "Enlightened One", "Trickster"]);
  console.log("class tier order tests passed");
}
{
  // Matching a name against the game's lists takes shortcuts; the answer has to be the one the plain way gives.
  const { bestMatch, canonical, similarity } = await import("../src/fuzzy.ts");
  const plainly = (text, choices, threshold = 0.75) => {
    let best = null;
    for (const value of choices) {
      const score = similarity(text, value);
      if (!best || score > best.score) best = { value, score };
      if (score >= 1) break;
    }
    return best && best.score >= threshold ? best : null;
  };
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const parts = ["Iron", "Steel", "Silver", "Sword", "Lance", "Bow", "Lv 2", "Lv 3", "+5", "Élan", "Burn", "Modern", "Hi1da", "of", "Rally", "Shield", "0rb"];
  const names = [...new Set(Array.from({ length: 220 }, () => Array.from({ length: 1 + random(3) }, () => parts[random(parts.length)]).join(" ")))];
  names.push("iron sword", ""); // the same name spelled twice (the first wins), and an empty one
  const typo = (name) => {
    const at = random(name.length + 1);
    return [name, name.toUpperCase(), name.slice(0, at) + name.slice(at + 1), name.slice(0, at) + "x" + name.slice(at), name.replace(/ /g, ""), name.replace(/rn/g, "m").replace(/l/g, "1")][random(6)];
  };
  for (let i = 0; i < 3000; i++) {
    const text = typo(typo(names[random(names.length)]));
    const threshold = [0.75, 0.8, 0.5][random(3)];
    assert.deepEqual(bestMatch(text, names, threshold), plainly(text, names, threshold), JSON.stringify([text, threshold]));
  }
  for (const text of ["", "?", "zzzz", "Lv 4"]) assert.deepEqual(bestMatch(text, names), plainly(text, names), text);
  assert.equal(canonical("Iron Sword", new Set(["Iron Swords", "IRON SWORD!"]).values()), "IRON SWORD!"); // one pass over the choices
  assert.equal(canonical("Iron Sword", []), null);
  console.log("name matching tests passed");
}
{
  // The reference tables behind every link are built once per import, not once per link.
  const { shareImport } = await import("../src/reference/sharedImport.ts");
  let importChanged = () => {};
  const builds = [];
  const shared = shareImport(() => new Promise((resolve, reject) => builds.push({ resolve, reject })), (changed) => { importChanged = changed; });
  assert.equal(shared.current(), null);
  assert.equal(shared.load(), shared.load());
  assert.equal(builds.length, 1);
  builds[0].resolve("first");
  assert.equal(await shared.load(), "first");
  assert.equal(shared.current(), "first"); // there at once for whatever appears next

  // Another import: built again, and an old build that finishes late never replaces the new one.
  importChanged();
  assert.equal(shared.current(), null);
  const late = shared.load();
  importChanged();
  const latest = shared.load();
  assert.equal(builds.length, 3);
  builds[2].resolve("third");
  assert.equal(await latest, "third");
  builds[1].resolve("second");
  assert.equal(await late, "second");
  assert.equal(shared.current(), "third");

  // A build that failed is tried again (Try again after an error), and one that fails late doesn't undo a newer one.
  importChanged();
  const failed = shared.load();
  builds[3].reject(new Error("unreadable"));
  await assert.rejects(failed, /unreadable/);
  assert.equal(shared.current(), null);
  const again = shared.load();
  builds[4].resolve("again");
  assert.equal(await again, "again");
  assert.equal(builds.length, 5);
  console.log("shared reference data tests passed");
}
