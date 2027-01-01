import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ROUTES, RULES, attackPair, hasEnding, isByleth, pairCharKey, pairRoutes, pairsByPartner, sameBase, shortNote,
} from "../src/reference/supportRules.ts";

const wiki = JSON.parse(readFileSync(new URL("../src/reference/wiki/fe-wiki.json", import.meta.url), "utf8"));
// The wiki's pairs as the page gets them: ranks from the ranks each pair has a note for when the list has none.
const PAIRS = wiki.supports.map((p) => ({ ...p, ranks: p.ranks ?? Object.keys(p.avail ?? {}), notes: p.notes ?? [] }));
const pair = (notes, ranks = ["C", "B", "A"], a = "Felix", b = "Sylvain") => ({ a, b, ranks, avail: {}, notes });
const ROUTE_NAME = new RegExp(ROUTES.map((r) => r.name).join("|"), "i");

test("every route note in the support data is read as a lock", () => {
  const noted = PAIRS.filter((p) => p.notes.some((n) => ROUTE_NAME.test(n)));
  assert.ok(noted.length > 60, `expected the data's route notes, found ${noted.length}`);
  for (const p of noted) {
    const routes = pairRoutes(p);
    assert.ok(routes, `${p.a} & ${p.b}: "${p.notes.join(" ")}" isn't read as a route lock`);
    // A route the note says "only" for is among the routes; one it says "cannot" for isn't.
    for (const route of ROUTES) {
      const text = p.notes.join(" ");
      if (new RegExp(`only[^.]*${route.name}`, "i").test(text)) assert.ok(routes.includes(route.id), `${p.a} & ${p.b}: ${route.name}`);
      if (new RegExp(`Cannot be supported on ${route.name}`, "i").test(text)) assert.ok(!routes.includes(route.id), `${p.a} & ${p.b}: not ${route.name}`);
    }
  }
});

test("each wording in the data gives its route", () => {
  const cases = [
    ["Can only grow supports on the Blue Lions and Azure Moon routes", ["am"]],
    ["Can only be supported on the Blue Lions and Azure Moon routes", ["am"]],
    ["Can only grow supports on the Black Eagles and Crimson Flower routes", ["cf"]],
    ["Can only be supported on the Black Eagles and Crimson Flower routes", ["cf"]],
    ["Can only grow supports on the Golden Deer and Verdant Wind routes", ["vw"]],
    ["Can only be supported on the Golden Deer and Verdant Wind routes", ["vw"]],
    ["Can only grow supports in Crimson Flower", ["cf"]],
    ["Can only be supported in Crimson Flower", ["cf"]],
    ["Can only grow supports in the Crimson Flower route", ["cf"]],
    ["Cannot be supported on Crimson Flower", ["ss", "am", "vw"]],
    ["Can be supported on Silver Snow from Chapter 12 onwards. Cannot be supported on Crimson Flower", ["ss", "am", "vw"]],
  ];
  for (const [note, routes] of cases) {
    assert.ok(PAIRS.some((p) => p.notes.includes(note)), `the data no longer has "${note}"`);
    assert.deepEqual(pairRoutes(pair([note])), routes, note);
  }
  assert.equal(pairRoutes(pair([])), null);
  assert.equal(pairRoutes(pair(["Requires the downloadable content"])), null);
});

test("every Linked Attack pair that adds Attack is a real support pair", () => {
  const known = new Set(PAIRS.map((p) => [p.a, p.b].map((n) => (isByleth(n) ? "Byleth" : n)).sort().join("|")));
  for (const [x, y] of RULES.attackPairs) assert.ok(known.has([x, y].sort().join("|")), `${x} & ${y} isn't in the support data`);
  assert.equal(new Set(RULES.attackPairs.map((p) => [...p].sort().join("|"))).size, RULES.attackPairs.length, "a pair is listed twice");
});

test("attackPair matches either order and either Byleth", () => {
  assert.equal(attackPair("Hubert", "Edelgard"), true);
  assert.equal(attackPair("Byleth (F)", "Claude"), true);
  assert.equal(attackPair("Dimitri", "Byleth (M)"), true);
  assert.equal(attackPair("Felix", "Dimitri"), false);
});

test("paired endings: S with Byleth, or A between two others", () => {
  assert.equal(hasEnding(pair([], ["C", "B", "A", "S"], "Byleth (M)", "Edelgard")), true);
  assert.equal(hasEnding(pair([], ["C", "B", "A", "A+"])), true);
  // A is enough between two others (the wiki lists an ending for all but five pairs who stop there), not with Byleth.
  assert.equal(hasEnding(pair([], ["C", "B", "A"])), true);
  assert.equal(hasEnding(pair([], ["C", "B"])), false);
  assert.equal(hasEnding(pair([], ["C", "B", "A"], "Alois", "Shamir")), false);
  assert.equal(hasEnding(pair([], ["C", "B", "A"], "Byleth (M)", "Shamir")), false);
  assert.ok(PAIRS.some(hasEnding) && PAIRS.some((p) => !hasEnding(p)));
});

test("a row's short note: route locks first, then DLC, Byleth's S-support, then chapter locks", () => {
  assert.deepEqual(shortNote(pair(["Can only grow supports on the Blue Lions and Azure Moon routes"])),
    { text: "AM only", title: "Azure Moon only", kind: "route" });
  assert.deepEqual(shortNote(pair(["Cannot be supported on Crimson Flower", "Requires the downloadable content"])),
    { text: "Not CF", title: "Not on Crimson Flower", kind: "route" });
  assert.deepEqual(shortNote(pair(["Requires the downloadable content", "Available from Chapter 3"])),
    { text: "DLC", title: "Needs the downloadable content", kind: "dlc" });
  assert.equal(shortNote(pair(["Only if Byleth has not S-Supported another unit", "Chapter 12"])).text, "S only");
  assert.deepEqual(shortNote(pair(["Available from Chapter 12"])), { text: "Locked", title: "Chapter lock: see the notes", kind: "lock" });
  assert.equal(shortNote(pair(["Reward: a recipe"])), null);
  for (const p of PAIRS) shortNote(p); // every pair in the data gets an answer without throwing
});

test("partners are listed for one Byleth only, keyed by Characters page keys", () => {
  const pairs = [
    pair([], ["C", "B", "A", "S"], "Byleth (M)", "Edelgard"),
    pair([], ["C", "B", "A", "S"], "Byleth (F)", "Edelgard"),
    pair([], ["C", "B", "A"], "Edelgard", "Hubert"),
    pair([], ["C", "B", "A"], "Felix", "Sylvain"),
  ];
  const male = pairsByPartner(pairs, "edelgard", "M");
  assert.deepEqual([...male.keys()], ["byleth", "hubert"]);
  assert.equal(male.get("byleth"), pairs[0]);
  assert.equal(pairsByPartner(pairs, "edelgard", "F").get("byleth"), pairs[1]);
  assert.deepEqual([...pairsByPartner(pairs, "byleth", "F").keys()], ["edelgard"]);
  assert.equal(pairsByPartner(pairs, "dimitri", "M").size, 0);
});

test("names: Byleth's two entries are one person", () => {
  assert.equal(pairCharKey("Byleth (F)"), "byleth");
  assert.equal(pairCharKey("Hilda"), "hilda");
  assert.equal(sameBase("Byleth (M)", "Byleth (F)"), true);
  assert.equal(sameBase("Felix", "Felix"), true);
  assert.equal(sameBase("Felix", "Sylvain"), false);
});
