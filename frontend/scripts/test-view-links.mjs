import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// The 1.6.0 views link the names they show like the unit cards do: known classes, items, battalions and characters
// open the Archive, a unit of the run opens the Roster, and a name the import doesn't know stays plain text.
const reference = {
  characters: [{ key: "lysithea", name: "Lysithea", house: "Golden Deer" }, { key: "lorenz", name: "Lorenz", house: "Golden Deer" }],
  classes: [{ name: "Warlock" }, { name: "Mage" }],
  abilities: [], crests: [], combat_arts: [], magic: [],
  items: [{ name: "Iron Sword", kind: "Weapon", rank: "E" }, { name: "Vulnerary", kind: "Item" }],
  battalions: [{ name: "Alpha Company", description: "", endurance: 40 }],
};

const unit = (key, name, extra = {}) => ({ key, name, full_name: name, class_name: "", personal_ability: "", level: 10, ...extra });

test("the Roster's windows and Compare runs link the names they show", async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, watch: null }, esbuild: { jsx: "automatic" },
    plugins: [{
      name: "view-ssr-inputs",
      transform(source, id) {
        if (id.endsWith("/reference/types.ts")) {
          const hook = source.indexOf("export function useReference()");
          assert.ok(hook >= 0);
          return source.slice(0, hook) + `export function useReference() { return ${JSON.stringify(reference)}; }`;
        }
        // The window's frame portals into the page; here it just draws its contents.
        if (id.endsWith("/components/Modal.tsx")) {
          return `import { createElement as h } from "react";
export function Modal(p) { return h("div", null, p.actions, p.children, p.footer); }`;
        }
      },
    }],
  });
  try {
    const { NavProvider } = await server.ssrLoadModule("/src/nav.tsx");
    const nav = { route: { page: "roster" }, go() {}, back() {}, canBack: false };
    const render = (el) => renderToStaticMarkup(h(NavProvider, { nav }, el));
    const textOf = (markup) => markup.replace(/<[^>]*>/g, "");
    const links = (html) => [...html.matchAll(/<button type="button" class="ref-link"[^>]*>(.*?)<\/button>/g)].map((m) => textOf(m[1]));
    const noop = () => {};

    await t.test("Armory links weapons and items it knows", async () => {
      const { ArmoryWindow } = await server.ssrLoadModule("/src/components/Armory.tsx");
      const units = [unit("lysithea", "Lysithea", { inventory: [{ name: "Iron Sword", uses: 40, full: 40 }, { name: "Odd Trinket", uses: 1, full: 1 }] })];
      const html = render(h(ArmoryWindow, { units, onOpen: noop, onClose: noop }));
      assert.deepEqual(links(html), ["Iron Sword"]);
      assert.match(html, /title="Look up Iron Sword in Weapons"/);
      assert.match(html, /Odd Trinket/);
    });

    await t.test("Fallen links the unit to the Roster and a named foe to the Archive", async () => {
      const { FallenWindow } = await server.ssrLoadModule("/src/components/Fallen.tsx");
      const units = [
        unit("raphael", "Raphael", { death: { battle_id: null, battle_name: "Gronder Field", turn: 3, by: "Lorenz", manual: false, step: null } }),
        unit("ignatz", "Ignatz", { death: { battle_id: null, battle_name: "Gronder Field", turn: 4, by: "Archer 4", manual: false, step: null } }),
      ];
      const html = render(h(FallenWindow, { units, runId: "r", part2: false, battleVersion: 0, onClose: noop }));
      assert.deepEqual(links(html), ["Raphael", "Lorenz", "Ignatz"]);
      assert.match(html, /title="Open Raphael on the Roster"/);
      assert.match(textOf(html), /Gronder Field, turn 3, to Lorenz/);
      assert.match(textOf(html), /Gronder Field, turn 4, to Archer 4/);
    });

    await t.test("Recruitment links army units to the Roster and others to the Archive", async () => {
      const { RecruitmentWindow } = await server.ssrLoadModule("/src/components/Recruitment.tsx");
      const units = [unit("lysithea", "Lysithea")];
      const html = render(h(RecruitmentWindow, { units, runId: "r", route: null, part2: false, battleVersion: 0, onClose: noop }));
      assert.match(html, /title="Open Lysithea on the Roster"/);
      assert.ok(links(html).includes("Lysithea"));
    });

    await t.test("Compare units links each unit and its class", async () => {
      const { CompareUnitsWindow } = await server.ssrLoadModule("/src/components/CompareUnits.tsx");
      const units = [unit("lysithea", "Lysithea", { class_name: "Warlock" }), unit("lorenz", "Lorenz", { class_name: "Unknown Class" })];
      const html = render(h(CompareUnitsWindow, {
        units, runId: "r", current: "lysithea", part2: false, valuesOf: () => ({}), ebstOf: () => 0, fmtEbst: String,
        valuesLabel: "Base", lensName: null, battleVersion: 0, onClose: noop,
      }));
      const shown = links(html);
      assert.ok(shown.includes("Lysithea") && shown.includes("Warlock"), shown.join(", "));
      assert.ok(!shown.includes("Unknown Class"));
      assert.match(html, /Unknown Class/);
    });

    await t.test("Before battle links the battalion, items and classes a line names", async () => {
      const { CheckLine } = await server.ssrLoadModule("/src/components/BeforeBattle.tsx");
      const who = unit("lysithea", "Lysithea", { battalion: "Alpha Company" });
      assert.deepEqual(links(render(h(CheckLine, { unit: who, kind: "battalion", text: "Alpha Company: 4 of 40 endurance" }))), ["Alpha Company"]);
      assert.deepEqual(links(render(h(CheckLine, { unit: who, kind: "uses", text: "Iron Sword: 3 of 40 uses left" }))), ["Iron Sword"]);
      assert.deepEqual(links(render(h(CheckLine, { unit: who, kind: "exam", text: "Can take the Warlock exam" }))), ["Warlock"]);
      assert.deepEqual(links(render(h(CheckLine, { unit: who, kind: "uses", text: "Odd Trinket is used up" }))), []);
    });

    await t.test("Compare runs links its top units to their characters", async () => {
      const { Result } = await server.ssrLoadModule("/src/components/battle/CompareRuns.tsx");
      const runs = [{ id: "a", name: "Run A" }, { id: "b", name: "Run B" }];
      const totals = runs.map(() => ({ battles: 0, seconds: 0, turns: null, losses: 0, level_ups: 0, flawless: 0 }));
      const top = [[{ key: "lysithea", name: "Lysithea", score: 9 }], [{ key: "enemy", name: "Death Knight", score: 1 }]];
      const html = render(h(Result, { runs, comparison: { totals, top, chapters: [] } }));
      assert.deepEqual(links(html), ["Lysithea"]);
      assert.match(html, /Death Knight/);
    });
  } finally {
    await server.close();
  }
});
