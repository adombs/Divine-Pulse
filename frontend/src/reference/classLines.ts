/**
 * Class lines, for the No reclassing check (ruleCheck.ts). The game has no class trees, only skill requirements, so a
 * line is a weapon family: the families a class's certification and weapons are built on. A unit keeps to its line
 * while every class it takes shares a family with the first trained class it had (Myrmidon: swords; Fighter: axes,
 * bows or gauntlets; Monk: magic). Classes anyone can be in, and the ones the game gives (Commoner, Noble, the lords'
 * classes, Enlightened One, Dancer), belong to no line and never break it. Hand-checked against the game's class list;
 * scripts/test-rule-check.mjs checks every class a player can take is listed one way or the other.
 */

export type ClassFamily = "sword" | "lance" | "axe" | "bow" | "brawling" | "magic";

/** Every class with a line, by its English name (the female name of a class too). */
export const CLASS_LINES: Readonly<Record<string, readonly ClassFamily[]>> = {
  // Beginner
  Myrmidon: ["sword"],
  Soldier: ["lance"],
  Fighter: ["axe", "bow", "brawling"],
  Monk: ["magic"],
  // Intermediate
  Mercenary: ["sword"],
  Thief: ["sword"],
  "Armored Knight": ["axe"],
  Cavalier: ["lance"],
  Brigand: ["axe"],
  Archer: ["bow"],
  Brawler: ["brawling"],
  Mage: ["magic"],
  "Dark Mage": ["magic"],
  Priest: ["magic"],
  "Pegasus Knight": ["lance"],
  // Advanced
  Hero: ["sword", "axe"],
  Swordmaster: ["sword"],
  Assassin: ["sword", "bow"],
  "Fortress Knight": ["axe"],
  Paladin: ["lance"],
  "Wyvern Rider": ["axe"],
  Warrior: ["axe"],
  Sniper: ["bow"],
  Grappler: ["brawling"],
  Warlock: ["magic"],
  "Dark Bishop": ["magic"],
  Bishop: ["magic"],
  // Master
  "Falcon Knight": ["lance", "sword"],
  "Wyvern Lord": ["axe", "lance"],
  "Mortal Savant": ["sword", "magic"],
  "Great Knight": ["axe"],
  "Bow Knight": ["bow", "lance"],
  "Dark Knight": ["magic", "lance"],
  "Holy Knight": ["magic", "lance"],
  "War Master": ["brawling", "axe"],
  Gremory: ["magic"],
  // Cindered Shadows
  Trickster: ["sword", "magic"],
  "War Monk": ["brawling", "magic"],
  "War Cleric": ["brawling", "magic"],
  "Dark Flier": ["magic"],
  Valkyrie: ["magic"],
};

/** Classes in no line: anyone can be in them, or the game puts a unit there. */
export const NO_LINE: ReadonlySet<string> = new Set([
  "Noble", "Commoner", "Dancer", "Enlightened One", "Lord", "Armored Lord", "Emperor", "High Lord", "Great Lord",
  "Wyvern Master", "Barbarossa", "Agastya", "Death Knight", "King of Liberation", "Saint", "Flame Emperor", "Archbishop",
  "Ruffian", "Verrat",
]);

/** A class's families, or undefined for a class in no line (or one this table doesn't know, which never counts). */
export function lineOf(className: string): readonly ClassFamily[] | undefined {
  return CLASS_LINES[className.trim()];
}

/** Whether `className` keeps to the line whose families are `line`. */
export function inLine(line: readonly ClassFamily[], className: string): boolean {
  const families = lineOf(className);
  return !families || families.some((f) => line.includes(f));
}
