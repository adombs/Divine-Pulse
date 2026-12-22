import { CONCEPT_ICON } from "../../icons/concepts";
import { isStoryClass, tierRank } from "../../reference/links";
import { gameLanguageLocale } from "../../gameLanguage";
import { useMemo, useState } from "react";
import type { Unit } from "../../api";
import { useSprites } from "../battle/mapIcons";
import { CLASS_UNIT, EXCLUSIVE_CLASS_OWNERS } from "../../reference/classSprites";
import "./classes.css";
import { useNav } from "../../nav";
import { canonical, searchMatches } from "../../fuzzy";
import { GENDER_OPTIONS } from "../FilterLabel";
import { Character, ClassStats, GameClass, ReferenceData, SKILL_LABEL, STAT_KEYS, STAT_LABEL, TIERS, Tier } from "../../reference/types";
import { revealCard } from "../ui";
import { MasterDetail } from "../layout";
import { TierIcon, TierLabel } from "./TierIcon";
import { Icon } from "../Icon";
import { useSpoiler } from "../../spoilers";
import { CheckChips, CheckList, FilterMenu, NoMatches, SearchBox, Segmented, useSort } from "../common";
import { compareValues, fmt, VIEW_HINT, VIEW_LABEL, type View } from "./classViews";
import { ClassCard, ClassSprite } from "./ClassCard";
import { CompareClassesWindow } from "./CompareClasses";
import { classPicksKey, COMPARE_QUERY, MAX_COMPARED, readClassPicks, togglePick } from "../../classComparison";
import { keepChoice, storedRaw } from "../../keptChoices";
import { toHash } from "../../routes";
import { AbilitiesTable, ArtsTable, InventoryTable, MagicTable } from "./ArchiveTables";

type ColKey = keyof ClassStats;
type SortKey = "name" | "tier" | ColKey | "total";

const COLS: ColKey[] = [...STAT_KEYS, "mv"];

interface Props {
  units: Unit[];
  part2: boolean;
  /** The loaded run, whose battles give its units' levels; null without one. */
  runId?: string | null;
  /** Changes when a battle ends, to read the levels again. */
  battleVersion?: number;
}

/** Catch accidental duplicate sprite choices while developing the reference data. */
export function assertClassSpriteRotation(classes: GameClass[], characters: Character[]) {
  const known = new Set(characters.map((c) => c.key));
  const regularPicks = classes.filter((c) => !EXCLUSIVE_CLASS_OWNERS[c.name]).map((c) => CLASS_UNIT[c.name]?.who);
  const firstPass = regularPicks.slice(0, characters.length);
  const exclusiveOwnersMatch = Object.entries(EXCLUSIVE_CLASS_OWNERS).every(([name, owner]) => CLASS_UNIT[name]?.who === owner);
  if (!exclusiveOwnersMatch || firstPass.length !== characters.length || new Set(firstPass).size !== firstPass.length || firstPass.some((who) => !who || !known.has(who)) || regularPicks.some((who) => !who || !known.has(who))) {
    throw new Error("Exclusive classes must use their canonical owners; ordinary classes must rotate through every character before repeating.");
  }
}

const TIER_OPTIONS = TIERS.map((t) => [t, <TierLabel key={t} tier={t} />] as const);
const GENDERS = GENDER_OPTIONS;

type Gender = "Male" | "Female";

// The Values view, tiers and genders last chosen, kept between visits. The search starts empty.
const CHOICES_KEY = "divine-pulse-classes-choices";

interface Choices {
  view: View;
  tiers: Tier[];
  genders: Gender[];
}

function readChoices(): Choices {
  const fallback: Choices = { view: "growths", tiers: [], genders: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Record<keyof Choices, unknown>> | null;
    const list = <T,>(value: unknown, known: readonly T[]): T[] =>
      Array.isArray(value) ? known.filter((k) => value.includes(k)) : [];
    return {
      view: typeof saved?.view === "string" && Object.hasOwn(VIEW_LABEL, saved.view) ? (saved.view as View) : fallback.view,
      tiers: list(saved?.tiers, TIERS),
      genders: list<Gender>(saved?.genders, ["Male", "Female"]),
    };
  } catch {
    return fallback;
  }
}

function saveChoices(choices: Choices) {
  try {
    localStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
  } catch {
    // Storage unavailable: the choices last until the page is left.
  }
}

export type ClassesTab = "classes" | "arts" | "abilities" | "magic" | "weapons" | "items";

/** The Archive's tab counts for the classes and gear tabs (ArchivePage.tsx draws the header). */
export function classesTabCounts(data: ReferenceData | null, showStoryClasses: boolean): Record<ClassesTab, number | undefined> {
  return {
    classes: data?.classes.filter((c) => showStoryClasses || !isStoryClass(c.name)).length,
    arts: data?.combat_arts.length,
    abilities: data?.abilities.length,
    magic: data?.magic.length,
    weapons: data?.items.filter((i) => i.kind === "Weapon").length,
    items: data?.items.filter((i) => i.kind !== "Weapon").length,
  };
}

/** One of the Archive's classes and gear tabs. */
export function ClassesView({ tab, data, units, part2, runId = null, battleVersion = 0 }: Props & { tab: ClassesTab; data: ReferenceData }) {
  const nav = useNav();
  if (import.meta.env.DEV) assertClassSpriteRotation(data.classes, data.characters);
  const q = nav.route.q ?? "";
  return tab === "classes" ? (
    <ClassTable data={data} units={units} part2={part2} runId={runId} battleVersion={battleVersion} />
  ) : tab === "arts" ? (
    <ArtsTable key={q} data={data} units={units} initial={q} />
  ) : tab === "magic" ? (
    <MagicTable key={q} data={data} initial={q} />
  ) : tab === "weapons" ? (
    <InventoryTable key={`weapons-${q}`} data={data} units={units} initial={q} weapons />
  ) : tab === "items" ? (
    <InventoryTable key={`items-${q}`} data={data} units={units} initial={q} />
  ) : (
    <AbilitiesTable key={q} data={data} units={units} initial={q} />
  );
}

/** The address this app session last opened the Compare panel at, so closing it can step back instead of adding an entry. */
let comparePushed: string | null = null;

function ClassTable({ data, units, part2, runId = null, battleVersion = 0 }: { data: ReferenceData } & Props) {
  const nav = useNav();
  const [showStoryClasses] = useSpoiler("storyClasses");
  const availableClasses = data.classes.filter((c) => showStoryClasses || !isStoryClass(c.name));
  const [choices, setChoices] = useState<Choices>(readChoices);
  const { view, tiers, genders } = choices;
  // An updater, so two changes in one go (Clear: tiers, then genders) both count.
  const choose = (change: Partial<Choices>) =>
    setChoices((now) => {
      const next = { ...now, ...change };
      saveChoices(next);
      return next;
    });
  const setView = (next: View) => choose({ view: next });
  const setTiers = (next: Tier[]) => choose({ tiers: next });
  const setGenders = (next: Gender[]) => choose({ genders: next });
  const [filter, setFilter] = useState("");
  const selected = nav.route.id ?? null;
  const select = (name: string) => nav.go({ page: "archive", tab: "classes", id: name });
  const { sort, header } = useSort<SortKey>({ key: "tier", dir: 1 }, ["name", "tier"], { key: "divine-pulse-classes-sort", columns: ["name", "tier", ...COLS, "total"] });
  const sprites = useSprites();

  const cols = view === "growths" ? STAT_KEYS.slice() : COLS;
  const value = (c: GameClass, k: ColKey) => (c[view] as Partial<ClassStats>)[k] ?? 0;
  const total = (c: GameClass) => STAT_KEYS.reduce((n, k) => n + value(c, k), 0);

  const rows = useMemo(() => {
    const list = availableClasses.filter(
      (c) =>
        (!tiers.length || tiers.includes(c.tier)) &&
        (!genders.length || !c.gender || genders.includes(c.gender)) &&
        searchMatches(filter, c.name, c.tier, ...c.abilities, c.mastery_ability, c.mastery_art, ...c.types, ...c.proficient.map((s) => SKILL_LABEL[s])),
    );
    const order = new Map(data.classes.map((c, i) => [c.name, i]));
    const val = (c: GameClass): number | string =>
      sort.key === "name" ? c.name : sort.key === "tier" ? tierRank(c) : sort.key === "total" ? total(c) : value(c, sort.key);
    // Within a tier, classes go alphabetically (the game's own order puts Pegasus Knight and Dancer apart from theirs).
    const within = (a: GameClass, b: GameClass) => sort.key === "tier" ? a.name.localeCompare(b.name, gameLanguageLocale()) : order.get(a.name)! - order.get(b.name)!;
    return list.sort((a, b) => compareValues(val(a), val(b)) * sort.dir || within(a, b));
  }, [data, tiers, genders, filter, sort, view, showStoryClasses]);

  // The id comes from the URL: accept a misspelt or differently cased class name too.
  const wanted = selected && (showStoryClasses || !isStoryClass(selected)) ? canonical(selected, availableClasses.map((c) => c.name)) : null;
  const current = availableClasses.find((c) => c.name === wanted) ?? rows[0] ?? null;

  // Compare: up to four classes, kept per run; the panel has its own address (?q=compare), so Back closes it.
  const names = availableClasses.map((c) => c.name);
  const picksKey = classPicksKey(runId);
  const [kept, setKept] = useState(() => ({ key: picksKey, picks: readClassPicks(storedRaw(picksKey), names) }));
  const picks = kept.key === picksKey ? kept.picks.filter((n) => names.includes(n)) : readClassPicks(storedRaw(picksKey), names);
  const setPicks = (next: string[]) => {
    keepChoice(picksKey, next);
    setKept({ key: picksKey, picks: next });
  };
  const comparing = nav.route.q === COMPARE_QUERY;
  const openCompare = () => {
    const route = { page: "archive" as const, tab: "classes", ...(nav.route.id ? { id: nav.route.id } : {}), q: COMPARE_QUERY };
    comparePushed = toHash(route);
    nav.go(route);
  };
  const closeCompare = () => {
    if (comparePushed === toHash(nav.route) && nav.canBack) {
      comparePushed = null;
      nav.back();
    } else {
      nav.go({ page: "archive", tab: "classes", ...(nav.route.id ? { id: nav.route.id } : {}) }, { replace: true });
    }
  };
  const full = picks.length >= MAX_COMPARED;

  const cardCompare = current && (
    <button
      type="button"
      className="btn small class-compare-open"
      onClick={() => {
        if (!picks.includes(current.name)) setPicks(togglePick(picks, current.name));
        openCompare();
      }}
      disabled={full && !picks.includes(current.name)}
      title={full && !picks.includes(current.name) ? `At most ${MAX_COMPARED} classes at once: untick one in the table` : `Compare ${current.name} with other classes`}
    >
      <Icon name={CONCEPT_ICON.classes} /> Compare
    </button>
  );

  const detail = current && (
    <ClassCard key={current.name} c={current} data={data} units={units} part2={part2} sprites={sprites} runId={runId} battleVersion={battleVersion} actions={cardCompare} />
  );

  return (
    <MasterDetail wide detail={detail}>
      <section>
        <div className="toolbar">
          <SearchBox placeholder="Search class, ability, skill" value={filter} onChange={setFilter} />
          <Segmented
            label="Values"
            value={view}
            onChange={setView}
            options={(Object.keys(VIEW_LABEL) as View[]).map((v) => [v, VIEW_LABEL[v], VIEW_HINT[v]] as const)}
          />
          <FilterMenu
            count={tiers.length + genders.length}
            onClear={() => {
              choose({ tiers: [], genders: [] });
              return () => choose({ tiers, genders });
            }}
            chips={
              <>
                <CheckChips options={TIER_OPTIONS} value={tiers} onChange={setTiers} />
                <CheckChips options={GENDERS} value={genders} onChange={setGenders} />
              </>
            }
          >
            <CheckList label="Tier" columns={2} options={TIER_OPTIONS} value={tiers} onChange={setTiers} />
            <CheckList label="Usable By" columns={2} options={GENDERS} value={genders} onChange={setGenders} />
          </FilterMenu>
          <button type="button" className="btn small class-compare-open" onClick={openCompare} title="The ticked classes side by side, all three stat views at once">
            <Icon name={CONCEPT_ICON.classes} /> Compare{picks.length ? ` (${picks.length})` : ""}
          </button>
        </div>
        <div className="table-wrap">
          <table className="units ref-table">
            <thead>
              <tr>
                <th className="class-compare-col" scope="col"><span className="sr-only">Compare</span></th>
                {header("tier", "Class", { className: "left", title: "Sort by tier (Unique → DLC), click again to reverse" })}
                {cols.map((k) => header(k, STAT_LABEL[k], { stat: k }))}
                {header("total", "Total", { className: "bst-col", title: "Sum of the nine stats (Mv not included)" })}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.name}
                  className={current?.name === c.name ? "selected" : ""}
                  onClick={() => {
                    select(c.name);
                    revealCard();
                  }}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && select(c.name)}
                >
                  <td className="class-compare-col" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={picks.includes(c.name)}
                      disabled={full && !picks.includes(c.name)}
                      onChange={() => setPicks(togglePick(picks, c.name))}
                      onKeyDown={(e) => e.stopPropagation()}
                      aria-label={`Compare ${c.name}`}
                      title={full && !picks.includes(c.name) ? `At most ${MAX_COMPARED} classes at once` : `Compare ${c.name}`}
                    />
                  </td>
                  <td className="left name-cell">
                    <div className="class-lead">
                      <ClassSprite c={c} index={sprites} units={units} data={data} size={36} />
                      <div className="who-text">
                      <span className="who-name class-name">
                        <TierIcon tier={c.tier} size={20} />
                        {c.name}
                        {c.gender && (
                          <span className="gender-mark" title={`${c.gender} only`}>
                            <Icon name={c.gender === "Male" ? CONCEPT_ICON.male : CONCEPT_ICON.female} />
                          </span>
                        )}
                      </span>
                      <span className="who-class">
                        {c.tier}
                        {c.level ? ` · Lv ${c.level}` : ""} · {c.types.join(", ")}
                      </span>
                      </div>
                    </div>
                  </td>
                  {cols.map((k) => {
                    const m = view === "boosts" ? c.mount_boosts[k] : undefined;
                    return (
                      <td key={k} className="num" title={m ? `${m > 0 ? "+" : ""}${m} more while mounted` : undefined}>
                        {fmt(value(c, k), view)}
                        {m ? <span className={`mark mount ${m < 0 ? "neg" : ""}`}>{m > 0 ? `+${m}` : m}</span> : null}
                      </td>
                    );
                  })}
                  <td className="num bst-col">{fmt(total(c), view)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <NoMatches
              what="classes"
              onReset={() => {
                setFilter("");
                setTiers([]);
                setGenders([]);
              }}
            />
          )}
        </div>
      </section>
      {comparing && (
        <CompareClassesWindow picks={picks} setPicks={setPicks} classes={sortedForPicker(availableClasses)} data={data} units={units} runId={runId} battleVersion={battleVersion} onClose={closeCompare} />
      )}
    </MasterDetail>
  );
}


/** The Compare panel's class list: by tier, then name, as the table starts. */
function sortedForPicker(classes: GameClass[]): GameClass[] {
  return [...classes].sort((a, b) => tierRank(a) - tierRank(b) || a.name.localeCompare(b.name, gameLanguageLocale()));
}
