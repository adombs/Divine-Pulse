/**
 * Fuzzy matching for names, classes and abilities: the same rules as the backend (backend/app/names.py), so a
 * suggestion shown while typing is what the server will store. Tolerates case, accents, punctuation, spacing,
 * Confusable characters (0/O, 1/l/I, rn/m) and small typos; numbers must agree ("Lv 2" never matches "Lv 3").
 */

export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CONFUSABLE: Record<string, string> = { "0": "o", "1": "l", i: "l", "|": "l", "5": "s", "8": "b" };

function shape(text: string): string {
  return normalize(text)
    .replace(/[01i|58]/g, (c) => CONFUSABLE[c])
    .replace(/rn/g, "m")
    .replace(/ /g, "");
}

/** Real numbers ("Lv 2", "+5"), not digits used in place of letters ("Hi1da", "B0w"). */
const numbers = (text: string) => (text.match(/\d+(?![a-z])/g) ?? []).join(",");

/** difflib-style ratio: 2 * matches / total length, from the longest common subsequence of characters. */
function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = up;
    }
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}

/** The highest ratio two texts of these lengths could have. */
const mostAlike = (a: string, b: string) => (2 * Math.min(a.length, b.length)) / (a.length + b.length);

/** A name's compared forms. */
interface Forms { name: string; numbers: string; shape: string }
const formsOf = (text: string): Forms => {
  const name = normalize(text);
  return { name, numbers: numbers(name), shape: shape(text) };
};

/** 0..1 similarity between two names; 0 also when it can't be over `floor`, without comparing their letters. */
function compare(a: Forms, b: Forms, floor = 0): number {
  if (!a.name || !b.name) return 0;
  if (a.name === b.name) return 1;
  if (a.numbers !== b.numbers) return 0;
  if (a.shape === b.shape) return 0.97;
  if (Math.max(mostAlike(a.name, b.name), mostAlike(a.shape, b.shape) * 0.98) <= floor) return 0;
  return Math.max(ratio(a.name, b.name), ratio(a.shape, b.shape) * 0.98);
}

/** 0..1 similarity between two names. */
export function similarity(a: string, b: string): number {
  return compare(formsOf(a), formsOf(b));
}

/** The forms of the names matched against (the game's own lists), so each is worked out once and not for every link. */
const choiceForms = new Map<string, Forms>();
const MAX_CHOICE_FORMS = 5000; // several times the game's names; past it, start again rather than grow without end
function choiceFormsOf(choice: string): Forms {
  let forms = choiceForms.get(choice);
  if (!forms) {
    if (choiceForms.size >= MAX_CHOICE_FORMS) choiceForms.clear();
    forms = formsOf(choice);
    choiceForms.set(choice, forms);
  }
  return forms;
}

export interface Match {
  value: string;
  score: number;
}

export function bestMatch(text: string, choices: Iterable<string>, threshold = 0.75): Match | null {
  const wanted = formsOf(text);
  if (!wanted.name) return null;
  // Nearly every name is spelled as the game spells it: look for that before comparing any letters.
  const known = [...choices].map((value) => ({ value, forms: choiceFormsOf(value) }));
  const exact = known.find((c) => c.forms.name === wanted.name);
  if (exact) return { value: exact.value, score: 1 };
  let best: Match | null = null;
  for (const { value, forms } of known) {
    const score = compare(wanted, forms, best?.score ?? 0);
    if (score > (best?.score ?? 0)) best = { value, score };
  }
  return best && best.score >= threshold ? best : null;
}

/** The canonical spelling of a known name, or null when nothing is close enough. */
export function canonical(text: string, choices: Iterable<string>, threshold = 0.75): string | null {
  return bestMatch(text, choices, threshold)?.value ?? null;
}

/**
 * Search: every word of the query must appear in one of the texts, either as part of a word ("pro" finds
 * "Prowess") or as a close match for a longer word ("lysithia" finds "Lysithea", "gremroy" finds "Gremory").
 */
export function searchMatches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const q = normalize(query);
  if (!q) return true;
  const hay = normalize(texts.filter(Boolean).join(" "));
  if (hay.includes(q)) return true;
  const words = hay.split(" ");
  return q.split(" ").every(
    (term) => hay.includes(term) || (term.length >= 4 && words.some((w) => Math.abs(w.length - term.length) <= 2 && similarity(term, w) >= 0.8)),
  );
}
