import { CONCEPT_ICON } from "../icons/concepts";
import "./character/panels.css";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { readKeptOne, useKept } from "../keptChoices";
import { Icon, IconButton } from "./Icon";
import { BeforeBattleButton } from "./BeforeBattle";
import { api, LABELS, type Battle, RunSummary, STAT_KEYS, StatKey, Unit, VALUE_KEYS, ValueKey } from "../api";
import { characterKeyOfUnit } from "../portraits";
import { useNav } from "../nav";
import { searchMatches } from "../fuzzy";
import { passes, usePeopleFilters } from "../filters";
import { heightOf, isFemale, useReference } from "../reference/types";
import { crestLabel } from "../reference/crests";
import { PeopleFilterChips, PeopleFilterFields, usePeopleFilterCount } from "./PeopleFilters";
import { FilterChip, FilterMenu, NoMatches, SearchBox, Segmented, compareValues, useSort } from "./common";
import { AbilityLink, ArtLink, CharLink, ClassLink, CrestLink, ItemLink, SpellLink } from "./Links";
import { AbilityIcon, ArtIcon, ItemIcon } from "../reference/icons";
import { SkillIcon } from "./SkillIcon";
import { RankIcon } from "./RankIcon";
import { SKILL_LABEL, type SkillKey } from "../reference/types";
import { GearIcon } from "./battle/gameIcons";
import { EquipMark } from "./EquipMark";
import {
  computeEbst,
  multiplierOf,
  MultiplierKey,
  EbstConfig,
  EbstResult,
  EbstType,
  fmtEbst,
  OTHER_KEYS,
  OtherKey,
  typeLabel,
} from "../ebst";
import { featuresOf, hasColumn, rosterSort, type GameFeatures } from "../games";
import { ToastState } from "./Toasts";
import { Portrait, StatTip, Switch, TypeButtons } from "./ui";
import { useAffiliationIcon } from "./AffiliationIcon";
import { DetailCard, EmptyState, MasterDetail, PageHeader, Section, StatusChip } from "./layout";
import { CharacterHero } from "./character/CharacterHero";
import { SpriteFace, unitSprite } from "./character/CharacterFace";
import { BattalionHistoryButton, BattalionPanel } from "./character/Battalion";
import { ClassMasteryPanel } from "./character/ClassMastery";
import { tidyAbility } from "../appearance";
import { TeamExportButton } from "./TeamExport";
import { PlansFromRunNote } from "./PlansFromRunNote";
import { plural } from "../format";
import { PlannerButton } from "./planner/Planner";
import { TeamPlanButton } from "./planner/TeamPlan";
import { CompareFromCardButton, CompareUnitsButton } from "./CompareUnits";
import { MarkMenu, UnitMarks } from "./MarkMenu";
import { validMarks, type Mark } from "../marks";
import { deathText } from "../deaths";
import { FallenButton, FallenWindowAtRoute } from "./Fallen";
import { ArmoryButton } from "./Armory";
import { usePageKeys } from "./Shortcuts";
import { openRosterWindow } from "../useRosterWindow";
import type { RosterWindow } from "../rosterWindows";
import { RecruitmentButton } from "./Recruitment";
import { RosterMore } from "./RosterMore";
import { SCORE_EXPLANATION, fmtScore } from "../score";
import { readHiddenColumns, readRosterView, type RosterView } from "../rosterView";
import { LUCK_FILTERS, clearWithLuck, luckFilterCount, luckKind, luckLabel, points, shownLuckFilter, type Luck, type LuckFilter } from "../growthLuck";
import { useRunGrowthLuck } from "../useRunGrowthLuck";
import { useRunBattles } from "../runBattles";
import { ClassHistoryPanel } from "./character/ClassHistoryPanel";
import { SinceLastBattlePanel } from "./character/SinceLastBattlePanel";
import { RosterColumns } from "./RosterColumns";

type SortKey = "name" | "ebst" | "score" | "luck" | ValueKey;
type Mode = "base" | "displayed";

const LUCK_EXPLANATION = "Luck: stat points gained from level-ups in battle, minus the points their growth rates expected. Above 0 is lucky. Level-ups outside battle aren't recorded.";

const NUMERIC_COLS: { key: SortKey; label: string; title?: string }[] = [
  { key: "hp", label: "HP" },
  { key: "mv", label: "Mv" },
  ...STAT_KEYS.map((k) => ({ key: k as SortKey, label: LABELS[k] })),
  { key: "ebst", label: "eBST" },
  { key: "score", label: "Score", title: `Score: ${SCORE_EXPLANATION}` },
  { key: "luck", label: "Luck", title: LUCK_EXPLANATION },
];

const isValueKey = (k: SortKey): k is ValueKey => (VALUE_KEYS as readonly string[]).includes(k);
const isOther = (k: ValueKey): k is OtherKey => (OTHER_KEYS as readonly string[]).includes(k);

/** "Compare all as": an eBST setup applied to every unit for display only. null = each unit's own. */
type Lens = { name: string; cfgFor: (u: Unit) => EbstConfig } | null;

const valuesFor = (u: Unit, mode: Mode) => (mode === "base" ? u.base_values : u.displayed);
const cfgFor = (u: Unit, lens: Lens) => (lens ? lens.cfgFor(u) : u.ebst_effective);
const resultFor = (u: Unit, mode: Mode, lens: Lens): EbstResult => computeEbst(valuesFor(u, mode), cfgFor(u, lens));

const describeEbst = (cfg: EbstConfig) => {
  const times = (key: MultiplierKey) => (multiplierOf(cfg, key) === 1 ? "" : ` ×${multiplierOf(cfg, key)}`);
  // Under Auto and a single type the multiplier is the counted stat's own, so each is named.
  const side = (type: EbstType, flex: MultiplierKey, physical: MultiplierKey, magical: MultiplierKey) => {
    if (type === "flex") return times(flex);
    if (type !== "auto") return times(type === "physical" ? physical : magical);
    const named = [physical, magical].filter((k) => times(k)).map((k) => `${LABELS[k as ValueKey]}${times(k)}`);
    return named.length ? ` (${named.join(", ")})` : "";
  };
  const parts = [
    `Offense ${typeLabel(cfg.offense)}${side(cfg.offense, "off_flex", "str", "mag")}`,
    `Defense ${typeLabel(cfg.defense)}${side(cfg.defense, "def_flex", "def", "res")}`,
    ...OTHER_KEYS.filter((k) => cfg.stats.includes(k)).map((k) => `${LABELS[k]}${times(k)}`),
  ];
  const weighted = Object.keys(cfg.multipliers ?? {}).length > 0;
  return `(${parts.join(" + ")}) ÷ ${weighted ? "the multipliers' total" : parts.length}`;
};

interface CompareState {
  on: boolean;
  offense: EbstType;
  defense: EbstType;
}

const COMPARE_KEY = "divine-pulse-ebst-compare";

/** The comparison switch and choices, remembered in this browser. Never saved to units. */
function useCompare(): [CompareState, (v: CompareState) => void] {
  const [value, setValue] = useState<CompareState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COMPARE_KEY) ?? "null");
      if (saved && typeof saved.on === "boolean" && saved.offense && saved.defense) return saved;
    } catch {
      /* storage unavailable */
    }
    return { on: false, offense: "auto", defense: "auto" };
  });
  const update = (v: CompareState) => {
    setValue(v);
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(v));
    } catch {
      /* storage unavailable */
    }
  };
  return [value, update];
}

const VIEW_KEY = "divine-pulse-roster-view";
/** The Roster's Level-up luck filter (All, Lucky, Unlucky), kept between visits. */
const LUCK_KEY = "divine-pulse-roster-luck";
const COLUMNS_KEY = "divine-pulse-roster-columns";
/** Hidden until ticked in Columns: the default table is exactly as wide as its place. */
const HIDDEN_AT_FIRST: readonly SortKey[] = ["luck"];
const DEFAULT_VIEW: RosterView<SortKey> = { sort: { key: "ebst", dir: -1 }, mode: "displayed" };

function savedView(): RosterView<SortKey> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(VIEW_KEY);
  } catch {
    /* storage unavailable */
  }
  return readRosterView(raw, ["name", ...NUMERIC_COLS.map((c) => c.key)], DEFAULT_VIEW);
}

// The in-game stat bars fill at roughly this value.
const BAR_MAX = 60;

function valueOf(u: Unit, key: SortKey, mode: Mode, lens: Lens = null, luck?: Map<string, Luck> | null): number | string {
  if (key === "name") return u.name.toLowerCase();
  if (key === "luck") return luck?.get(u.key)?.difference ?? 0;
  if (key === "ebst") return resultFor(u, mode, lens).ebst;
  if (key === "score") return u.score ?? 0;
  return valuesFor(u, mode)[key];
}

interface Props {
  run: RunSummary | null;
  units: Unit[];
  flashKey: string | null;
  /** Show post-timeskip portraits. */
  part2: boolean;
  onGoToRuns: () => void;
  toasts: ToastState;
  /** Changes when a battle ends: the run's battles are read again for the luck column. */
  battleVersion: number;
}

export function Dashboard({ run, units, flashKey, part2, onGoToRuns, toasts, battleVersion }: Props) {
  const [view] = useState(savedView);
  const features = featuresOf(run);
  const { sort: picked, setSort, header: sortHeader } = useSort<SortKey>(view.sort, ["name"]);
  // The picked sort and columns are kept for every run; a game without one of them falls back for its own runs only.
  const sort: { key: SortKey; dir: 1 | -1 } = rosterSort(picked, features);
  const gameCols = NUMERIC_COLS.filter((c) => hasColumn(features, c.key)).map((c) => ({ ...c, label: features.statLabels[c.key as ValueKey] ?? c.label }));
  const [keptMode, setMode] = useState<Mode>(view.mode);
  const mode: Mode = features.baseValues ? keptMode : "displayed";
  /** What the list sorts by unless told otherwise. */
  const mainCol: SortKey = rosterSort(DEFAULT_VIEW.sort, features).key;
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ sort: picked, mode: keptMode }));
    } catch {
      /* storage unavailable */
    }
  }, [picked, keptMode]);
  const [filter, setFilter] = useState("");
  const [keptLuck, setLuckFilter] = useKept<LuckFilter>(LUCK_KEY, (raw) => readKeptOne(raw, LUCK_FILTERS, "all"));
  // Columns the player hid (Columns menu), kept between visits; Name always shows.
  const [hiddenCols, setHiddenCols] = useKept<SortKey[]>(COLUMNS_KEY, (raw) => readHiddenColumns(raw, NUMERIC_COLS.map((c) => c.key), HIDDEN_AT_FIRST));
  const toggleCol = (key: SortKey) => {
    const hide = !hiddenCols.includes(key);
    const next = hide ? [...hiddenCols, key] : hiddenCols.filter((k) => k !== key);
    if (!gameCols.some((c) => !next.includes(c.key))) return;
    setHiddenCols(next);
    // The list is never sorted by a column that isn't there.
    if (hide && sort.key === key) setSort(key === mainCol ? { key: "name", dir: 1 } : DEFAULT_VIEW.sort);
  };
  const rosterKeys = useMemo(() => new Set(units.map((u) => u.key)), [units]);
  const battlesRead = useRunBattles(run?.id ?? null, battleVersion);
  const runBattles = battlesRead.state === "ready" ? battlesRead.battles : null;
  const luck = useRunGrowthLuck(run?.id ?? null, battleVersion, rosterKeys);
  // The kept luck filter applies once the run has level-up luck to show: while it is read, or with none, everyone is
  // listed, rather than an empty Roster.
  const luckFilter = features.battles ? shownLuckFilter(keptLuck, luck) : "all";
  // The luck filter brings its numbers along.
  const cols = gameCols.filter((c) => !hiddenCols.includes(c.key) || (c.key === "luck" && luckFilter !== "all"));
  const nav = useNav();
  const selected = nav.route.id ?? null;
  const setSelected = (key: string, replace = false) => nav.go({ page: "roster", id: key }, { replace });
  const ref = useReference();
  // Affiliation uses the shared people filters (current run is implied here).
  const [keptPeople] = usePeopleFilters();
  const peopleFields: ("affiliation" | "status")[] = features.reference ? ["affiliation", "status"] : ["status"];
  // An affiliation picked in a Three Houses run doesn't empty the Roster of a game without affiliations.
  const people = useMemo(() => (features.reference ? keptPeople : { ...keptPeople, affiliations: [] }), [keptPeople, features.reference]);
  const [peopleCount, clearPeople] = usePeopleFilterCount(peopleFields);
  const houseOf = useMemo(() => new Map(ref?.characters.map((c) => [c.key, c.house] as const) ?? []), [ref]);
  const [nameWidth, setNameWidth] = useState(() => {
    const stored = Number(localStorage.getItem("divine-pulse-roster-name-width"));
    return stored >= 140 && stored <= 420 ? stored : 184;
  });
  const resizeStart = useRef<{ x: number; width: number } | null>(null);
  const [compare, setCompare] = useCompare();
  // Marks being saved, shown straight away; each is dropped once the units read back with it (or the save fails).
  const [pendingMarks, setPendingMarks] = useState<Record<string, Mark[]>>({});
  const marksOf = (u: Unit): Mark[] => pendingMarks[u.key] ?? validMarks(u.marks);
  useEffect(() => {
    setPendingMarks((pending) => {
      const saved = (key: string) => validMarks(units.find((u) => u.key === key)?.marks).join();
      const left = Object.entries(pending).filter(([key, marks]) => saved(key) !== marks.join());
      return left.length === Object.keys(pending).length ? pending : Object.fromEntries(left);
    });
  }, [units]);
  // The run on screen now, for an Undo offered earlier.
  const runOnScreen = useRef<string | null>(null);
  runOnScreen.current = run?.id ?? null;
  // Clear All Marks, then Undo puts back the marks each unit wore, in the run they were cleared from.
  const clearAllMarks = (cleared: Record<string, Mark[]>) => {
    if (!run) return;
    const runId = run.id;
    void saveMarks(Object.fromEntries(Object.keys(cleared).map((key) => [key, []])));
    toasts.push({
      kind: "info",
      title: "Marks cleared",
      ttl: 9000,
      action: {
        label: "Undo",
        run: () => {
          const here = runOnScreen.current === runId;
          if (here) setPendingMarks((pending) => ({ ...pending, ...cleared }));
          api.setMarks(runId, cleared).catch((e) => {
            if (runOnScreen.current === runId)
              setPendingMarks((pending) => Object.fromEntries(Object.entries(pending).filter(([key]) => !(key in cleared))));
            toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message });
          });
        },
      },
    });
  };
  const saveMarks = async (marks: Record<string, Mark[]>) => {
    if (!run) return;
    setPendingMarks((pending) => ({ ...pending, ...marks }));
    try {
      await api.setMarks(run.id, marks);
    } catch (e) {
      setPendingMarks((pending) => Object.fromEntries(Object.entries(pending).filter(([key]) => !(key in marks))));
      toasts.push({ kind: "error", title: "Couldn't save the marks", body: (e as Error).message });
    }
  };

  // Each unit keeps its own HP/Mv/Dex/Spd/Lck/Cha toggles; only the two types are swapped.
  const lens: Lens = useMemo(() => {
    if (!compare.on || !features.ebst) return null;
    return {
      name: `${typeLabel(compare.offense)} / ${typeLabel(compare.defense)}`,
      cfgFor: (u: Unit) => ({ ...u.ebst_effective, offense: compare.offense, defense: compare.defense }),
    };
  }, [compare.on, compare.offense, compare.defense, features.ebst]);

  // Follow whichever unit was just scanned.
  useEffect(() => {
    if (flashKey) setSelected(flashKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashKey]);
  const show = (key: string) => setSelected(key);

  const sorted = useMemo(() => {
    const list = units.filter((u) => {
      if (!searchMatches(filter, u.name, u.full_name, u.class_name)) return false;
      if (luckFilter !== "all") {
        const own = luck?.get(u.key);
        if (!own || luckKind(own.difference) !== luckFilter) return false;
      }
      const key = characterKeyOfUnit(u);
      const dead = !!u.death;
      // Units the reference doesn't know (no portrait) only drop out for an affiliation or status filter.
      if (!key || !houseOf.has(key)) return !people.affiliations.length && passes({ ...people, routes: [] }, { key: "", house: "", inRun: true, dead }, { ignoreRun: true });
      return passes({ ...people, routes: [] }, { key, house: houseOf.get(key)!, inRun: true, dead }, { ignoreRun: true });
    });
    // The dead go last, in their own group, whatever the sort.
    return list.sort((a, b) => {
      return Number(!!a.death) - Number(!!b.death)
        || (sort.key === "luck" ? Number(!luck?.has(a.key)) - Number(!luck?.has(b.key)) : 0)
        || compareValues(valueOf(a, sort.key, mode, lens, luck), valueOf(b, sort.key, mode, lens, luck)) * sort.dir || a.name.localeCompare(b.name);
    });
  }, [units, sort.key, sort.dir, mode, filter, lens, people, houseOf, luck, luckFilter]);

  // With none picked, the first row's card shows.
  const current = units.find((u) => u.key === selected) ?? sorted[0] ?? null;
  // j and k step through the units as listed (shortcuts.ts).
  const stepUnit = (delta: number) => {
    if (!sorted.length) return false;
    const at = current ? sorted.findIndex((u) => u.key === current.key) : -1;
    const next = sorted[Math.min(sorted.length - 1, Math.max(0, at < 0 ? 0 : at + delta))];
    if (next && next.key !== current?.key) setSelected(next.key, true);
    document.querySelector<HTMLElement>(`[data-unit-row="${next?.key}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const offered = (w: RosterWindow) => features.rosterWindows.includes(w);
  usePageKeys({
    j: () => stepUnit(1),
    k: () => stepUnit(-1),
    b: () => { if (!units.length || !offered("before-battle")) return false; openRosterWindow(nav, "before-battle"); },
    c: () => { if (units.length < 2) return false; openRosterWindow(nav, "compare-units"); },
  });
  // The Planner's Previous and Next: the Roster as listed, then any of it the filters hide.
  const planOrder = useMemo(() => [...sorted, ...units.filter((u) => u.on_roster !== false && !sorted.includes(u))], [sorted, units]);

  if (!run) {
    return (
      <section className="roster-page">
        <PageHeader title="Roster" />
        <EmptyState title="No run yet">
          <p>Create a run to start tracking.</p>
          <button className="btn primary" onClick={onGoToRuns}>
            Create a Run
          </button>
        </EmptyState>
      </section>
    );
  }

  const toCheck = units.filter(needsCheck).length;

  const header = (key: SortKey, label: string, note?: string, className = "") =>
    sortHeader(key, key === "name" ? <>{label}<span
      className="name-resize"
      role="separator"
      aria-label="Resize name column"
      aria-orientation="vertical"
      aria-valuenow={nameWidth}
      tabIndex={0}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        resizeStart.current = { x: e.clientX, width: nameWidth };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!resizeStart.current) return;
        setNameWidth(Math.max(140, Math.min(420, resizeStart.current.width + e.clientX - resizeStart.current.x)));
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        const width = resizeStart.current ? Math.max(140, Math.min(420, resizeStart.current.width + e.clientX - resizeStart.current.x)) : nameWidth;
        setNameWidth(width);
        localStorage.setItem("divine-pulse-roster-name-width", String(width));
        resizeStart.current = null;
      }}
      onPointerCancel={() => { resizeStart.current = null; }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.stopPropagation();
        const width = Math.max(140, Math.min(420, nameWidth + (e.key === "ArrowRight" ? 16 : -16)));
        setNameWidth(width);
        localStorage.setItem("divine-pulse-roster-name-width", String(width));
      }}
    /></> : label, key === "name" ? { className } : { className, stat: key, note: note && `${note}.` });

  return (
    <section className="roster-page list-page">
      <PageHeader
        title="Roster"
        actions={
          <>
            {/* What's opened before a battle has a button; the other windows are in More, their own buttons hidden (styles/roster-layout.css). */}
            {units.length > 0 && (
              <>
                {offered("before-battle") && <BeforeBattleButton units={planOrder} runId={run.id} part2={part2} battleVersion={battleVersion} />}
                {offered("team-plan") && <TeamPlanButton units={planOrder} runId={run.id} part2={part2} toasts={toasts} battleVersion={battleVersion} />}
                <CompareUnitsButton
                  units={planOrder}
                  runId={run.id}
                  current={current?.key ?? null}
                  part2={part2}
                  valuesOf={(u) => valuesFor(u, mode)}
                  ebstOf={(u) => resultFor(u, mode, lens).ebst}
                  fmtEbst={fmtEbst}
                  valuesLabel={!features.baseValues ? "" : mode === "base" ? "Base values" : "On screen"}
                  lensName={lens?.name ?? null}
                  battleVersion={battleVersion}
                />
                {offered("recruitment") && <span className="roster-fold">
                  <RecruitmentButton units={units} runId={run.id} route={run.route} part2={part2} battleVersion={battleVersion} />
                </span>}
                <span className="roster-fold">
                  <ArmoryButton units={planOrder} part2={part2} />
                </span>
              </>
            )}
            {offered("export-team") && <span className={units.length > 0 ? "roster-fold" : undefined}>
              <TeamExportButton run={run} units={[...sorted, ...units.filter((u) => !sorted.includes(u))]} part2={part2} battleVersion={battleVersion} />
            </span>}
            {units.length > 0 && <RosterMore />}
            <FallenWindowAtRoute units={units} runId={run.id} part2={part2} battleVersion={battleVersion} />
          </>
        }
        status={
          <>
            {toCheck > 0 && (
              <StatusChip tone="warn" title="Units marked ! have values that couldn't be read.">
                {toCheck} to check
              </StatusChip>
            )}
          </>
        }
      />
      {features.planner && <PlansFromRunNote run={run} units={units} toasts={toasts} />}
      <MasterDetail
        wide
        detail={
          current && (
            <UnitCard
              unit={current}
              units={planOrder}
              runId={run.id}
              battles={runBattles}
              mode={mode}
              lens={lens}
              part2={part2}
              toasts={toasts}
              marks={marksOf(current)}
              features={features}
            />
          )
        }
      >
        <div className="toolbar">
          <span className="toolbar-count">{plural(sorted.length, "Unit")}</span>
          <SearchBox placeholder="Name or class" value={filter} onChange={setFilter} />
          <FilterMenu
            count={peopleCount + luckFilterCount(luckFilter)}
            onClear={() => clearWithLuck(clearPeople, keptLuck, setLuckFilter)}
          >
            <PeopleFilterFields fields={peopleFields} />
            {units.length > 0 && features.battles && (
              <fieldset className="checklist roster-luck-field">
                <legend>Level-up luck</legend>
                <Segmented
                  label="Level-up luck"
                  value={luckFilter}
                  onChange={setLuckFilter}
                  disabled={!luck || luck.size === 0}
                  options={[
                    ["all", "All units"],
                    ["lucky", "Lucky", "Units at least 1 stat point over what their growth rates expected"],
                    ["unlucky", "Unlucky", "Units at least 1 stat point under what their growth rates expected"],
                  ]}
                />
                {(!luck || luck.size === 0) && <p className="muted small">Once the run has level-ups in recorded battles.</p>}
              </fieldset>
            )}
          </FilterMenu>
          {units.length > 0 && features.ebst && (
            <span className="battle-filter" title="Compare everyone with the same offense and defense types">
              <Switch checked={compare.on} onChange={(on) => setCompare({ ...compare, on })} label="Compare as" />
            </span>
          )}
          {units.length > 0 && <MarkMenu units={planOrder} marksOf={marksOf} part2={part2} onChange={saveMarks} onClearAll={clearAllMarks} />}
          <span className="toolbar-end">
            {features.baseValues && <Segmented
              label="Stat values"
              value={mode}
              onChange={setMode}
              options={[
                ["base", "Base", "Bonuses from abilities removed"],
                ["displayed", "On screen", "As shown in game"],
              ]}
            />}
            {units.length > 0 && <RosterColumns columns={gameCols} shown={cols} hidden={hiddenCols} onToggle={toggleCol} />}
          </span>
        </div>

        {/* On a row of their own, so a filter never pushes the toolbar's controls down. */}
        {peopleCount + luckFilterCount(luckFilter) > 0 && (
          <div className="roster-chips">
            <PeopleFilterChips fields={peopleFields} />
            {luckFilter !== "all" && (
              <FilterChip onClear={() => setLuckFilter("all")}>{luckFilter === "lucky" ? "Lucky" : "Unlucky"}</FilterChip>
            )}
          </div>
        )}

        {lens && (
          <div className="compare-bar on">
            <TypeButtons label="Offense" value={compare.offense} onChange={(offense) => setCompare({ ...compare, on: true, offense })} />
            <TypeButtons label="Defense" value={compare.defense} onChange={(defense) => setCompare({ ...compare, on: true, defense })} />
          </div>
        )}

        {units.length === 0 ? (
          <EmptyState title="No units yet">
            Start {features.shortName} in your emulator: your army is read from the game and added here by itself.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className={`units${cols.length === gameCols.length ? " every-column" : ""}${mode === "base" ? " base-values" : ""}`} style={{ "--name-width": `${nameWidth}px` } as CSSProperties}>
              <thead>
                <tr>
                  {header("name", "Name", undefined, "left")}
                  {cols.map((c) =>
                    c.key === "ebst" && lens
                      ? header(c.key, c.label, `${c.label} compared as ${lens.name} for every unit`, "ebst-col comparing")
                      : header(c.key, c.label, c.title, c.key === "ebst" ? "ebst-col" : ""),
                  )}
                </tr>
              </thead>
              <tbody>
                {sorted.map((u, i) => {
                  const result = resultFor(u, mode, lens);
                  const cfg = cfgFor(u, lens);
                  const suffix = lens ? ` (compared as ${lens.name})` : "";
                  const firstDead = !!u.death && !sorted[i - 1]?.death;
                  return (
                    <Fragment key={u.key}>
                    {firstDead && (
                      <tr className="fallen-divider">
                        <th colSpan={cols.length + 1} scope="rowgroup"><span><Icon name={CONCEPT_ICON.dead} />Fallen</span><FallenButton units={units} /></th>
                      </tr>
                    )}
                    <tr
                      className={`${current?.key === u.key ? "selected" : ""} ${flashKey === u.key ? "flash" : ""} ${u.death ? "fallen" : ""}`}
                      onClick={() => show(u.key)}
                      data-unit-row={u.key}
                      tabIndex={0}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), show(u.key))}
                      aria-selected={current?.key === u.key}
                    >
                      <td className="left name-cell" title={u.full_name || u.name}>
                        <div className="who">
                          <Portrait unit={u} part2={part2} size={34} />
                          <div className="who-text">
                            <span className="who-name">
                              <span className="who-label">{u.name}</span>
                              <UnitMarks marks={marksOf(u)} />
                              {u.death && (
                                <span className="fallen-mark" title={deathText(u)} aria-label={deathText(u)} role="img">
                                  <Icon name={CONCEPT_ICON.dead} />
                                </span>
                              )}
                              {u.boosted_unexplained.length > 0 && (
                                <span className="badge warn" title="Some values need checking. Open the unit to see which.">
                                  !
                                </span>
                              )}
                            </span>
                            {u.class_name && <span className="who-class">{u.class_name}</span>}
                          </div>
                        </div>
                      </td>
                      {cols.map((c) => {
                        if (c.key === "ebst") {
                          return (
                            <td key={c.key} className="num ebst-col" title={describeEbst(cfg) + suffix}>
                              {fmtEbst(result.ebst)}
                            </td>
                          );
                        }
                        if (c.key === "score") {
                          return (
                            <td key={c.key} className="num score-col">
                              {fmtScore(u.score)}
                            </td>
                          );
                        }
                        if (c.key === "luck") {
                          const own = luck?.get(u.key);
                          return (
                            <td key={c.key} className={`num luck-col ${own ? luckKind(own.difference) : ""}`} title={own ? `${luckLabel(own.difference)}: ${own.actual} gained, ${points(own.expected)} expected from ${own.counted} level-up${own.counted === 1 ? "" : "s"} in battle` : undefined}>
                              {own ? `${own.difference > 0 ? "+" : ""}${points(own.difference)}` : "—"}
                            </td>
                          );
                        }
                        const excluded = features.ebst && isValueKey(c.key) && !result.used.has(c.key) ? "excluded" : "";
                        const v = valueOf(u, c.key, mode) as number;
                        const bonus = isValueKey(c.key) ? u.effective_bonuses[c.key] : undefined;
                        const boosted = mode === "displayed" && isValueKey(c.key) && u.blue.includes(c.key);
                        return (
                          <td
                            key={c.key}
                            className={`num ${boosted ? "boosted" : ""} ${excluded}`}
                            title={excluded ? "Not counted in this unit's eBST" : undefined}
                          >
                            {v}
                            {mode === "base" && bonus ? (
                              <span className="mark bonus" title={`+${bonus} from abilities (${u.displayed[c.key as ValueKey]} on screen)`}>
                                +{bonus}
                              </span>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {sorted.length === 0 && (
              <NoMatches
                what="units"
                onReset={() => {
                  setFilter("");
                  clearPeople();
                  setLuckFilter("all");
                }}
              />
            )}
          </div>
        )}
      </MasterDetail>

    </section>
  );
}

const needsCheck = (u: Unit) => u.boosted_unexplained.length > 0;

/** A unit's status: Alive, or Fallen with a link to that step of the battle's replay (the tooltip says where). */
function DeathLink({ unit }: { unit: Unit }) {
  const nav = useNav();
  const d = unit.death;
  if (!d) return <span className="death-status alive"><Icon name={CONCEPT_ICON.heal} />Alive</span>;
  const label = <><Icon name={CONCEPT_ICON.dead} />Fallen</>;
  if (!d.battle_id) return <span className="death-status" title={deathText(unit)}>{label}{!d.manual && <span className="muted">(no recorded battle)</span>}</span>;
  return (
    <button
      type="button"
      className="ref-link death-status"
      title={`${deathText(unit)}. Open the battle at that step.`}
      onClick={() => nav.go({ page: "battle", id: d.battle_id!, fell: unit.key })}
    >
      {label}
    </button>
  );
}

/** A compact version of the in-game Status page for one unit. */
interface CardProps {
  unit: Unit;
  /** Everyone the Planner can step through (also tells its supports which Byleth the run has). */
  units: Unit[];
  runId: string;
  mode: Mode;
  lens: Lens;
  part2: boolean;
  toasts: ToastState;
  /** The unit's Roster marks as they stand (saving included), drawn left of the name in the Name field. */
  marks: Mark[];
  /** What the run's game has (eBST, battalions). */
  features: GameFeatures;
  /** The run's battles, for the Class history; null while they're read. */
  battles: Battle[] | null;
}

function UnitCard({ unit, units, runId, mode, lens, part2, toasts, marks, features, battles }: CardProps) {
  const left: StatKey[] = ["str", "mag", "dex", "spd"];
  const right: StatKey[] = (["lck", "def", "res", "cha"] as const).filter((k) => hasColumn(features, k));
  const label = (k: ValueKey) => features.statLabels[k] ?? LABELS[k];
  const values = valuesFor(unit, mode);
  const cfg = unit.ebst_effective;
  const own = computeEbst(values, cfg);
  const nav = useNav();
  const ref = useReference();

  const setEbst = async (body: Partial<EbstConfig>) => {
    try {
      await api.setUnitEbst(runId, unit.key, body);
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't update eBST", body: (e as Error).message });
    }
  };

  const toggle = (k: OtherKey) => {
    const on = cfg.stats.includes(k);
    setEbst({ stats: on ? cfg.stats.filter((s) => s !== k) : [...cfg.stats, k] });
  };

  const why = (k: ValueKey) => {
    const isOffense = k === "str" || k === "mag";
    const kind = isOffense ? cfg.offense : cfg.defense;
    const pair = isOffense ? "Str/Mag" : "Def/Res";
    const used = own.used.has(k);
    const how = kind === "auto" ? `the higher of ${pair}` : kind === "flex" ? `the average of ${pair}` : typeLabel(kind);
    return `${isOffense ? "Offense" : "Defense"}: ${typeLabel(kind)} (${how}). ${LABELS[k]} is ${used ? "" : "not "}counted in eBST.`;
  };

  const statRow = (k: ValueKey) => {
    const bonus = unit.effective_bonuses[k];
    const v = values[k];
    const used = !features.ebst || own.used.has(k); // without eBST no stat is left out
    return (
      <div className={`stat-row ${used ? "" : "excluded"}`} key={k}>
        {isOther(k) && features.ebst ? (
          <button
            type="button"
            className="stat-label stat-toggle"
            aria-pressed={used}
            onClick={() => toggle(k)}
          >
            <StatTip
              k={k}
              extra={
                used ? `Counted in eBST: click to leave it out.` : `Not counted in eBST: click to include it.`
              }
            >
              {label(k)}
            </StatTip>
          </button>
        ) : (
          <span className="stat-label stat-toggle fixed" data-on={used}>
            <StatTip k={k} extra={features.ebst ? why(k) : undefined}>
              {label(k)}
            </StatTip>
          </span>
        )}
        {k !== "hp" && k !== "mv" && (
          <span className="stat-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, (Math.max(0, v) / BAR_MAX) * 100)}%` }} />
          </span>
        )}
        <span className={`stat-value ${mode === "displayed" && unit.blue.includes(k) ? "boosted" : ""}`}>
          {v}
          {mode === "base" && bonus ? <span className="mark bonus">+{bonus}</span> : null}
          {unit.boosted_unexplained.includes(k) && (
            <span className="mark unknown" title="Blue in game, but the bonus is unknown.">
              ?
            </span>
          )}
        </span>
      </div>
    );
  };

  const abilityBonus = (name: string) => {
    const n = name.toLowerCase().replace(/\s+/g, "");
    const m = n.match(/^(hp|strength|magic|defense|resistance|speed|dexterity|movement)\+(\d)$/);
    return m ? `+${m[2]}` : null;
  };

  // The accessory is listed with the abilities, so equipment isn't repeated here.
  // Learned but not equipped.
  const equippedAbilities = new Set([unit.personal_ability, ...unit.abilities].map(tidyAbility));
  const learnedAbilities = (unit.learned_abilities ?? []).filter((a) => !equippedAbilities.has(a));
  const learnedArts = (unit.learned_arts ?? []).filter((a) => !unit.combat_arts?.includes(a));
  const carried = (unit.inventory ?? []).filter((it) => !features.spells || it.kind !== "spell");
  const spells = (unit.inventory ?? []).filter((it) => it.kind === "spell");

  const character = ref?.characters.find((ch) => ch.key === characterKeyOfUnit(unit));
  const crests = character?.crests ?? [];
  const icon = useAffiliationIcon(characterKeyOfUnit(unit));
  return (
    <DetailCard
      title={unit.name}
      scope="run"
      icon={icon}
      label={`${unit.name} details`}
      actions={
        <>
          {features.battles && <IconButton icon={CONCEPT_ICON.history} label="Battle Stats" onClick={() => nav.go({ page: "history", tab: "stats", id: unit.key })} className="card-history" />}
          {features.planner && <PlannerButton unit={unit} units={units} runId={runId} toasts={toasts} shortcut />}
          <CompareFromCardButton unitKey={unit.key} name={unit.name} enough={units.length >= 2} />
        </>
      }
    >
      <CharacterHero
        key={unit.key}
        name={unit.name}
        layout="flip"
        scope="run"
        face={<span className={`cv-face${unit.death ? " fallen" : ""}`}><Portrait unit={unit} part2={part2} size={104} /></span>}
        backFace={features.reference ? <SpriteFace sprite={unitSprite(unit)} name={unit.name} fallen={!!unit.death} /> : undefined}
        facts={[
          ["Name", <span key="name" className="cv-name-marked"><UnitMarks marks={marks} /><CharLink charKey={characterKeyOfUnit(unit)} title="Base stats, growths and skills in the Archive">{unit.full_name || unit.name}</CharLink></span>],
          ["Class", unit.class_name ? <ClassLink key="class" name={unit.class_name} /> : "—"],
          features.reference
            ? ["Crest", crests.length ? <span className="crest-marks">{crests.map((c) => <span key={`${c.name}-${c.major}`}><CrestLink name={c.name}>{crestLabel(c.name, c.major)}</CrestLink></span>)}</span> : "None"]
            : ["Gender", unit.gender || "—"],
          // Whether an Awakening unit has fallen isn't read yet: only what the player marked shows.
          ...(features.battles || unit.death ? [["Status", <DeathLink key="status" unit={unit} />] as [string, ReactNode]] : []),
        ]}
        backFacts={!features.reference ? undefined : [
          ["Gender", unit.gender || character?.gender || "—"],
          ["Affiliation", character?.house || "—"],
          ["Birthday", unit.birthday || character?.birthday || "—"],
          ["Height", heightOf(character, isFemale(unit.gender)) || "—"],
        ]}
      />

      <Section
        title="Stats"
        icon={CONCEPT_ICON.growth}
        right={
          features.ebst && (
            <StatTip k="ebst" extra={`This unit: ${describeEbst(cfg)}.`}>
              <span className="bst-chip">eBST {fmtEbst(own.ebst)}</span>
            </StatTip>
          )
        }
      >
        <div className="roster-stat-panel">
        {Object.keys(unit.skills ?? {}).length > 0 && (
          <div className="roster-skills" role="group" aria-label="Current skill ranks">
            {(Object.entries(unit.skills ?? {}) as [SkillKey, { rank: string; exp: number }][]).map(([skill, value]) => {
              const aptitude = character?.skills[skill]?.aptitude ?? null;
              const iconAptitude = aptitude === "budding" || aptitude === null ? undefined : aptitude;
              return <span className={`skill-chip roster-skill aptitude-chip ${aptitude ?? ""}`} key={skill} title={`${SKILL_LABEL[skill]}: ${value.rank} · ${value.exp} EXP within this rank${aptitude ? ` · ${aptitude.replace("_", " and ")}` : ""}`}>
                <SkillIcon skill={skill} aptitude={iconAptitude} /><RankIcon rank={value.rank} title="" />
              </span>;
            })}
          </div>
        )}
        <div className="vitals">
          <div className="vital hp">{statRow("hp")}</div>
          <div className="vital">{statRow("mv")}</div>
        </div>

        <div className="stat-grid">
          <div>{left.map(statRow)}</div>
          <div>{right.map(statRow)}</div>
        </div>

        {features.ebst && <div className="ebst-setup">
          <TypeButtons label="Offense" value={cfg.offense} onChange={(offense) => setEbst({ offense })} />
          <TypeButtons label="Defense" value={cfg.defense} onChange={(defense) => setEbst({ defense })} />
        </div>}
        {lens && (
          <p className="compare-note">
            The roster is comparing everyone as <b>{lens.name}</b> (for {unit.name}: eBST {fmtEbst(resultFor(unit, mode, lens).ebst)}).
            This unit's own types above are unchanged.
          </p>
        )}
        </div>
      </Section>

      <Section title="Equipment" icon={CONCEPT_ICON.equipment}>
        {carried.length > 0 || unit.accessory ? (
          <ul className="item-list">
            {carried.map((it, i) => (
              <li key={`${it.id}-${i}`}>
                <span>
                  <GearIcon kind={it.kind === "other" ? "item" : it.kind} weapon={it.weapon} name={it.name} /> <ItemLink name={it.name} /> {it.equipped && <span className="equip-mark-wrap" title="Equipped" aria-label="Equipped">{features.reference ? <EquipMark /> : <span className="muted small">Equipped</span>}</span>}
                </span>
                {/* Without a maximum an Awakening item is unbreakable (Falchion). */}
                <span className="rank">{it.full ? `${it.uses}/${it.full}` : features.reference ? `×${it.uses}` : ""}</span>
              </li>
            ))}
            {unit.accessory && !carried.some((it) => it.name === unit.accessory) && (
              <li className="accessory">
                <span>
                  <ItemIcon name={unit.accessory} />
                  <ItemLink name={unit.accessory}>{unit.accessory}</ItemLink>
                </span>
              </li>
            )}
          </ul>
        ) : (
          <p className="muted">No equipment</p>
        )}
      </Section>

      {features.spells && <Section title="Spells" icon={CONCEPT_ICON.spell}>
        {spells.length > 0 ? (
          <ul className="item-list">
            {spells.map((it, i) => (
              <li key={`${it.id}-${i}`}>
                <span>
                  <GearIcon kind="spell" weapon={it.weapon} name={it.name} /> <SpellLink name={it.name} />
                </span>
                <span className="rank">{it.full ? `${it.uses}/${it.full}` : it.uses}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No spells</p>
        )}
      </Section>}

      {features.combatArts && <Section title="Combat Arts" icon={CONCEPT_ICON.art}>
        {(unit.combat_arts?.length ?? 0) + learnedArts.length === 0 && <p className="muted">No combat arts</p>}
        {!!unit.combat_arts?.length && (
          <ul className="item-list">
            {unit.combat_arts.map((a) => (
              <li key={a}>
                <span>
                  <ArtIcon name={a} />
                  <ArtLink name={a} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {learnedArts.length > 0 && (
          <>
            <h4 className="sub-title">Learned</h4>
            <ul className="item-list">
              {learnedArts.map((a) => (
                <li key={a}>
                  <span>
                    <ArtIcon name={a} />
                    <ArtLink name={a} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>}

      <Section title={features.abilitiesLabel} icon={CONCEPT_ICON.ability}>
        {![unit.personal_ability, ...unit.abilities].some(Boolean) && learnedAbilities.length === 0 && <p className="muted">No {features.abilitiesLabel.toLowerCase()}</p>}
        <ul className="item-list">
          {[unit.personal_ability, ...unit.abilities].filter(Boolean).map((a, i) => (
            <li key={`${a}-${i}`} className={i === 0 && unit.personal_ability ? "personal" : ""}>
              <span>
                <AbilityIcon name={tidyAbility(a)} />
                <AbilityLink name={tidyAbility(a)} />
              </span>
              {abilityBonus(a) && <span className="mark bonus">{abilityBonus(a)}</span>}
            </li>
          ))}
        </ul>
        {learnedAbilities.length > 0 && (
          <>
            <h4 className="sub-title">Learned</h4>
            <ul className="item-list">
              {learnedAbilities.map((a) => (
                <li key={a}>
                  <span>
                    <AbilityIcon name={a} />
                    <AbilityLink name={a} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      {features.battalions && (
        <Section title="Battalion" icon={CONCEPT_ICON.battalion} summary={unit.battalion || (unit.battalion === "" ? "No battalion" : "Not read yet")} right={unit.battalion ? <BattalionHistoryButton battles={battles} /> : undefined}>
          <BattalionPanel unit={unit} scope="run" />
        </Section>
      )}

      {features.mastery && <Section title="Class Mastery" icon={CONCEPT_ICON.mastery} summary={unit.mastered_classes ? plural(unit.mastered_classes.length, "class", "classes") : "Not read yet"}>
        <ClassMasteryPanel unit={unit} />
        <ClassHistoryPanel unitKey={unit.key} battles={battles} />
      </Section>}

      {features.battles && <SinceLastBattlePanel unit={unit} battles={battles} />}

      {unit.boosted_unexplained.length > 0 && (
        <p className="notice">
          Some blue stats have an unknown bonus.{" "}
          The game has not supplied these values yet.
        </p>
      )}
    </DetailCard>
  );
}
