import assert from "node:assert/strict";
import test, { after } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const props = new Map();
const dataset = {};
globalThis.document = { documentElement: { dataset, style: { setProperty: (k, v) => props.set(k, v) } }, fonts: { add() {} } };

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { applyAppearance, loadAppearance } = await vite.ssrLoadModule("/src/appearance.ts");

test("the colour-blind palette is off unless chosen, and only a true choice turns it on", () => {
  store.clear();
  assert.equal(loadAppearance().colourBlind, false);
  store.set("divine-pulse-appearance", JSON.stringify({ colourBlind: true }));
  assert.equal(loadAppearance().colourBlind, true);
  store.set("divine-pulse-appearance", JSON.stringify({ colourBlind: "yes" }));
  assert.equal(loadAppearance().colourBlind, false);
});

test("applying it marks the page, and turning it off takes the mark away", () => {
  applyAppearance({ ...loadAppearance(), font: "system", colourBlind: true });
  assert.equal(dataset.palette, "colour-blind");
  applyAppearance({ ...loadAppearance(), font: "system", colourBlind: false });
  assert.equal("palette" in dataset, false);
});

test("the palette swaps the green and red tokens, and the map's HP bars follow", () => {
  const css = ["base", "map"].map((name) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8")).join("\n");
  const block = css.match(/:root\[data-palette="colour-blind"\] \{([^}]*)\}/)?.[1] ?? "";
  for (const token of ["--green", "--red", "--team-ally"]) assert.match(block, new RegExp(`${token}:`), token);
  assert.match(css, /:root \{[^}]*--team-enemy: var\(--red\)/);
  assert.match(css, /\[data-palette="colour-blind"\] \.map-hp\.enemy/);
  assert.match(css, /\[data-palette="colour-blind"\] \.map-hp\.ally/);
});

test("skill aptitudes carry a mark besides their colour", () => {
  const src = readFileSync(new URL("../src/components/SkillIcon.tsx", import.meta.url), "utf8");
  for (const [aptitude, mark] of [["strong", "▲"], ["weak", "▼"], ["budding", "✦"], ["weak_budding", "▼"]]) {
    assert.match(src, new RegExp(`${aptitude}: \\{[^}]*mark: "${mark}"`), aptitude);
  }
  assert.match(src, /skill-icon-mark" aria-hidden/);
});
