import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test, { after } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { splitRules } = await vite.ssrLoadModule("/src/exporting/snapshot.ts");

test("a picture's styles keep a var() shorthand that a longhand overrides, as written", () => {
  // Chromium's cssText turns this rule into blank longhands (font-size: ;), which a picture would drop.
  const css = ".team-stats thead th { font: 600 0.82rem var(--display); line-height: 1.15; }";
  assert.deepEqual(splitRules(css), [css]);
});

test("rules split at their closing brace, nested blocks, strings and comments included", () => {
  const css = `/* a { b } */ :root { --x: "}"; }
@import url("a.css");
@charset "utf-8";
@layer base, app;
@media (max-width: 600px) { .a { color: red; } .b { content: '{'; } }
@font-face { font-family: X; src: url(x.woff2); }`;
  assert.deepEqual(splitRules(css), [
    ':root { --x: "}"; }',
    "@layer base, app;",
    "@media (max-width: 600px) { .a { color: red; } .b { content: '{'; } }",
    "@font-face { font-family: X; src: url(x.woff2); }",
  ]);
});

// Contrast themes (Windows) and other forced colours drop box shadows and replace border and background colours, so
// a focus style that removes the outline and shows focus some other way goes invisible there. Every such rule needs
// a fallback in a `@media (forced-colors: active)` block of the same stylesheet: the same selector, giving an outline.
const SRC = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// Rules whose focus is already drawn by an outline elsewhere, which forced colours keep (only its colour changes).
const OUTLINE_ELSEWHERE = new Map([
  [".bc-open:focus-visible", "the battle card draws the outline (.battle-card:has(.bc-open:focus-visible))"],
  [".range2-bar input[type=\"range\"]:focus-visible", "the slider thumb draws the outline"],
  [".set-control .switch input:focus-visible + .switch-track", "the switch's label draws the outline"],
]);

function cssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
}

/** The shared rules are one stylesheet in several files: styles/index.css imports them in order. */
const INDEX = join(SRC, "styles", "index.css");
const sharedFiles = [...readFileSync(INDEX, "utf8").matchAll(/^@import "([^"]+)";/gm)].map((m) => join(SRC, "styles", m[1]));

/** Every stylesheet as [name, text], the shared one put together from its files. */
function stylesheets() {
  const own = cssFiles(SRC).filter((f) => f !== INDEX && !sharedFiles.includes(f)).map((f) => [relative(SRC, f), readFileSync(f, "utf8")]);
  return [["the shared styles", sharedFiles.map((f) => readFileSync(f, "utf8")).join("\n")], ...own];
}

test("every file in styles/ is imported once by its index", () => {
  assert.equal(new Set(sharedFiles).size, sharedFiles.length);
  assert.deepEqual(cssFiles(join(SRC, "styles")).filter((f) => f !== INDEX && !sharedFiles.includes(f)), []);
});

/** Top-level rules as [selector, body], with each @media block's rules under its condition. */
function rules(css) {
  const out = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const walk = (s, media) => {
    let i = 0;
    while (i < s.length) {
      const open = s.indexOf("{", i);
      if (open < 0) break;
      const head = s.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < s.length && depth) { if (s[j] === "{") depth++; else if (s[j] === "}") depth--; j++; }
      const body = s.slice(open + 1, j - 1);
      if (head.startsWith("@media")) walk(body, head);
      else if (!head.startsWith("@")) out.push({ selector: head.replace(/\s+/g, " "), body, media });
      i = j;
    }
  };
  walk(text, null);
  return out;
}

const forced = (m) => m !== null && /forced-colors:\s*active/.test(m);
const selectorsOf = (sel) => sel.split(/,(?![^(]*\))/).map((s) => s.trim());

test("the parser finds rules inside and outside @media blocks", () => {
  const found = rules("a:focus { outline: none; } @media (forced-colors: active) { a:focus { outline: 2px solid Highlight; } }");
  assert.deepEqual(found.map((r) => [r.selector, forced(r.media)]), [["a:focus", false], ["a:focus", true]]);
});

test("every focus style that removes the outline has a forced-colours outline in its stylesheet", () => {
  const missing = [];
  for (const [name, css] of stylesheets()) {
    const all = rules(css);
    const fallbacks = new Set(all.filter((r) => forced(r.media) && /outline:\s*(?!none)\S/.test(r.body)).flatMap((r) => selectorsOf(r.selector)));
    for (const r of all) {
      if (forced(r.media) || !/outline:\s*none/.test(r.body)) continue;
      for (const sel of selectorsOf(r.selector)) {
        if (!/:focus/.test(sel) || OUTLINE_ELSEWHERE.has(sel)) continue;
        if (!fallbacks.has(sel) && !fallbacks.has(sel.replace(/:focus(?!-)/g, ":focus-visible"))) missing.push(`${name}: ${sel}`);
      }
    }
  }
  assert.deepEqual(missing, [], "add an outline for these under @media (forced-colors: active)");
});

test("the exceptions still exist, so the list can't go stale", () => {
  const all = cssFiles(SRC).flatMap((f) => rules(readFileSync(f, "utf8"))).flatMap((r) => selectorsOf(r.selector));
  for (const sel of OUTLINE_ELSEWHERE.keys()) assert.ok(all.includes(sel), sel);
});
