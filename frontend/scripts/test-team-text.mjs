import assert from "node:assert/strict";
import test from "node:test";
import { teamAsText } from "../src/teamText.ts";

const claude = {
  name: "Claude", className: "Wyvern Lord", bst: 312, score: "95",
  stats: [["HP", 45], ["Str", 30], ["Mv", 8]], skills: [["Bow", "A"], ["Flying", "A+"]],
  equipment: ["Killer Bow 18/20", "Vulnerary ×3"], spells: [], arts: ["Curved Shot"], abilities: ["Leicester Lineage"],
  mastered: ["Wyvern Rider"], battalion: "Golden Deer Regiment", fell: "",
};
const ashe = { ...claude, name: "Ashe_2*", className: "", skills: [], equipment: [], arts: [], abilities: [], mastered: [], battalion: "", fell: "Fell in Chapter 9, turn 3, to Archer" };
const heading = { run: "Verdant Wind", tags: ["Hard", "Classic"], chapter: "Chapter 12 of 22" };

test("plain text: a line per part, empty parts left out, a blank line between units", () => {
  const text = teamAsText(heading, [claude, ashe], "text");
  assert.equal(text, [
    "Verdant Wind", "Hard, Classic · Chapter 12 of 22", "",
    "Claude · Wyvern Lord · BST 312 · Score 95", "HP 45  Str 30  Mv 8", "Skills: Bow A, Flying A+",
    "Equipment: Killer Bow 18/20, Vulnerary ×3", "Combat Arts: Curved Shot", "Abilities: Leicester Lineage",
    "Mastered: Wyvern Rider", "Battalion: Golden Deer Regiment", "",
    "Ashe_2* · No class · BST 312 · Score 95", "HP 45  Str 30  Mv 8", "Battalion: none", "Fell in Chapter 9, turn 3, to Archer", "",
  ].join("\n"));
});

test("Markdown: a heading per unit, the stats as a line Discord can show, names escaped", () => {
  const text = teamAsText(heading, [ashe], "markdown");
  assert.match(text, /^## Verdant Wind\nHard, Classic · Chapter 12 of 22\n\n### Ashe\\_2\\\*: No class\n/);
  assert.match(text, /\n\n- \*\*Stats:\*\* HP 45, Str 30, Mv 8\n/);
  assert.ok(!text.includes("|")); // Discord shows a table as its raw characters
  assert.match(text, /- \*\*Battalion:\*\* none\n- \*Fell in Chapter 9, turn 3, to Archer\*\n$/);
});

test("a battalion not read yet is left out, and a run without tags or chapter has only its name", () => {
  const text = teamAsText({ run: "Run" }, [{ ...claude, battalion: null }], "text");
  assert.ok(!text.includes("Battalion"));
  assert.ok(text.startsWith("Run\n\nClaude"));
});
