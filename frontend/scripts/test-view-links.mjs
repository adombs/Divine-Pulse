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
        // Server rendering reads the spoiler choices made in the test (the app's server snapshot is always "hidden").
        if (id.endsWith("/src/spoilers.ts")) return source.replace("() => HIDDEN)", "snapshot)");
        // The run's battles are read (there are none), or still being read when a test says so.
        if (id.endsWith("/src/runBattles.ts")) return `export const useRunBattles = () => ({ state: globalThis.battlesLoading ? "loading" : "ready", battles: [], retry() {} });`;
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
    // What is left outside the tags: each piece after a "<" counts from its ">".
    const textOf = (markup) => markup.split("<").map((piece, i) => (i ? piece.slice(piece.indexOf(">") + 1) : piece)).join("");
    const links = (html) => [...html.matchAll(/<button type="button" class="ref-link"[^>]*>(.*?)<\/button>/g)].map((m) => textOf(m[1]));
    const noop = () => {};

    await t.test("Armory links weapons and items it knows", async () => {
      const { ArmoryWindow } = await server.ssrLoadModule("/src/components/Armory.tsx");
      const units = [unit("lysithea", "Lysithea", { inventory: [{ name: "Iron Sword", uses: 40, full: 40 }, { name: "Odd Trinket", uses: 1, full: 1 }] })];
      const html = render(h(ArmoryWindow, { units, part2: false, onClose: noop }));
      assert.deepEqual(links(html).sort(), ["Iron Sword", "Lysithea", "Lysithea"]);
      assert.match(html, /title="Look up Iron Sword in Weapons"/);
      assert.match(html, /title="Open Lysithea on the Roster"/);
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
      assert.match(textOf(html), /Gronder Field3Lorenz/);
      assert.match(textOf(html), /Gronder Field4Archer 4/);
    });

    await t.test("Recruitment links army units to the Roster and others to the Archive", async () => {
      const { RecruitmentWindow } = await server.ssrLoadModule("/src/components/Recruitment.tsx");
      const units = [unit("lysithea", "Lysithea")];
      const html = render(h(RecruitmentWindow, { units, runId: "r", route: null, part2: false, battleVersion: 0, onClose: noop }));
      assert.match(html, /title="Open Lysithea on the Roster"/);
      assert.ok(links(html).includes("Lysithea"));
    });

    await t.test("Recruitment hides who the route takes away while route spoilers are hidden", async () => {
      const { RecruitmentWindow } = await server.ssrLoadModule("/src/components/Recruitment.tsx");
      const { setSpoiler } = await server.ssrLoadModule("/src/spoilers.ts");
      const units = [unit("lysithea", "Lysithea")];
      const props = { units, runId: "r", route: null, part2: false, battleVersion: 0, onClose: noop };
      setSpoiler("recruitment", false);
      const hidden = render(h(RecruitmentWindow, props));
      assert.match(hidden, /aria-label="Show who can still join"/);
      assert.doesNotMatch(textOf(hidden), /Recruitable|Until Chapter|Depends on route|Not on this route/);
      assert.match(hidden, /class="who recruit"/);
      assert.ok(links(hidden).includes("Lorenz"));
      setSpoiler("recruitment", true);
      try {
        const shown = render(h(RecruitmentWindow, props));
        assert.match(shown, /aria-label="Hide who can still join"/);
        assert.match(textOf(shown), /Until Chapter 12/);
        assert.match(shown, /class="who recruit (own-house|recruitable|depends|lost)"/);
        // Too late comes from the battles: no status is claimed before they are read.
        globalThis.battlesLoading = true;
        assert.doesNotMatch(textOf(render(h(RecruitmentWindow, props))), /Recruitable|Until Chapter|Too late/);
      } finally {
        globalThis.battlesLoading = false;
        setSpoiler("recruitment", false);
      }
    });

    await t.test("Export Team's statistics put each figure under its own heading", async () => {
      const { StatsTable } = await server.ssrLoadModule("/src/components/TeamExport.tsx");
      // As History's Character Stats keep them: the Score, then Battles to Tiles.
      const row = { id: "lysithea", name: "Lysithea", note: "", live: false, values: { combat: [68, 9, 51, 11, 612, 238, 7, 144, 95], growth: [1, 2, 3, 4, 5], records: [] } };
      const html = render(h(StatsTable, { units: [unit("lysithea", "Lysithea", { score: 68 })], rows: [row], totals: [], part2: false, face: "portrait", columns: ["score", "combat:0", "combat:1", "combat:7", "growth:0"] }));
      const cells = (part) => [...html.split(part)[1].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) => textOf(m[1])).slice(1, 6);
      assert.deepEqual(cells("<tbody>"), ["68", "9", "51", "95", "1"]);
      assert.deepEqual(cells("<tfoot>"), ["68", "9", "51", "95", "1"]);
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
    await t.test("History's Battalions tab links each battalion to the Archive and its leaders to the Roster", async () => {
      const { BattalionsSection } = await server.ssrLoadModule("/src/components/battle/BattalionsSection.tsx");
      const led = (key, name, battalion, endurance) => ({ key, name, battalion, battalion_exp: 0, battalion_endurance: endurance });
      const battles = [
        { id: "b1", started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T10:30:00Z", active: false, units: [led("lysithea", "Lysithea", "Alpha Company", 2), led("lorenz", "Lorenz", "Odd Band", 10)] },
      ];
      const html = render(h(BattalionsSection, { battles, roster: [], onOpen: noop }));
      const shown = links(html);
      assert.ok(shown.includes("Alpha Company") && shown.includes("Lysithea") && shown.includes("Lorenz"), shown.join(", "));
      assert.ok(!shown.includes("Odd Band"));
      assert.match(html, /title="Open Lysithea on the Roster"/);
      assert.match(textOf(html), /Low2 \/ 40/);
    });

    await t.test("The Chronicle words each happening as before, with units, classes and foes linked", async () => {
      const { HappeningLine } = await server.ssrLoadModule("/src/components/battle/ChronicleButton.tsx");
      const { happeningText } = await server.ssrLoadModule("/src/components/battle/runChronicle.ts");
      const { UnitLink } = await server.ssrLoadModule("/src/components/Links.tsx");
      const army = new Set(["Lysithea", "Lorenz"]);
      const unitOf = (name) => (army.has(name) ? h(UnitLink, { unitKey: name.toLowerCase(), name }) : name);
      const happenings = [
        { kind: "army", names: ["Lysithea", "Lorenz", "Guest"] },
        { kind: "joined", names: ["Lorenz"] },
        { kind: "class", name: "Lysithea", from: "Mage", to: "Warlock" },
        { kind: "mastered", name: "Lysithea", classes: ["Mage", "Odd Class"] },
        { kind: "milestone", name: "Lorenz", level: 20 },
        { kind: "fell", name: "Lorenz", by: "Lysithea", turn: 4 },
        { kind: "fell", name: "Guest", by: null, turn: null },
      ];
      const shown = happenings.map((happening) => render(h(HappeningLine, { happening, unit: unitOf })));
      assert.deepEqual(shown.map(textOf), happenings.map(happeningText));
      assert.deepEqual(links(shown[0]), ["Lysithea", "Lorenz"]);
      assert.deepEqual(links(shown[2]), ["Lysithea", "Mage", "Warlock"]);
      assert.deepEqual(links(shown[3]), ["Lysithea", "Mage"]);
      assert.deepEqual(links(shown[5]), ["Lorenz", "Lysithea"]);
      assert.deepEqual(links(shown[6]), []);
    });

    await t.test("The Team plan links each unit's next class", async () => {
      const source = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/components/planner/TeamPlan.tsx", import.meta.url), "utf8"));
      assert.match(source, /<ClassLink name=\{r\.nextClass\} \/>/);
    });
  } finally {
    await server.close();
  }
});
