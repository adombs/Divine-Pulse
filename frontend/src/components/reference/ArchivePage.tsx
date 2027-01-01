/**
 * The Archive: the game's reference in one place. Characters, Crests, Battalions and their Gambits (who and what you
 * field), then Classes and gear. Everything here is general: the same in every run; the run's own units are on the Roster.
 */
import { useMemo, useState } from "react";
import type { Unit } from "../../api";
import { useNav } from "../../nav";
import { useSpoiler } from "../../spoilers";
import { searchMatches } from "../../fuzzy";
import { useReference } from "../../reference/types";
import type { ReferenceData } from "../../reference/types";
import { DetailCard, MasterDetail, PageHeader } from "../layout";
import { FilterChip, FilterMenu, Loading, NoMatches, SearchBox, compareValues, useSort } from "../common";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon, IconButton } from "../Icon";
import { CharacterTable, CrestTable } from "./CharactersPage";
import { ClassesView, classesTabCounts } from "./ClassesPage";
import type { ClassesTab } from "./ClassesPage";
import { BattalionPanel } from "../character/Battalion";
import { GameImage } from "../GameImage";
import { ScopeTag } from "../character/CharacterHero";
import { RankIcon } from "../RankIcon";
import { RunNames, RunWhoCell } from "./RunWho";
import { leadersByBattalion } from "../../archiveRun";
import { BATTALION_RANKS, authorityOrder, canLead, withinAuthority, type BattalionRank } from "../../reference/battalionAuthority";
import { readKeptOne, useKept } from "../../keptChoices";
import { StepSlider } from "../Slider";
import { GambitTable } from "./GambitsTab";
import { gambitsOf, isPlayable } from "../../reference/gambits";
import { COMPARE_QUERY } from "../../classComparison";
import { battalionPick, gearPicksKey } from "../../gearComparison";
import { CompareBattalionsWindow } from "./CompareGear";
import { CompareButton, CompareHead, compareLabel, CompareTick, useComparing } from "./compareControls";
import "./archive.css";

type Tab = "characters" | "crests" | "battalions" | "gambits" | ClassesTab;
const TABS: Tab[] = ["characters", "crests", "battalions", "gambits", "classes", "arts", "abilities", "magic", "weapons", "items"];
const LABEL: Record<Tab, string> = {
  characters: "Characters", crests: "Crests", battalions: "Battalions", gambits: "Gambits", classes: "Classes", arts: "Combat Arts",
  abilities: "Abilities", magic: "Magic", weapons: "Weapons", items: "Items",
};

interface Props {
  units: Unit[];
  part2: boolean;
  /** The loaded run (null without one) and its battle version, for a class card's This run. */
  runId: string | null;
  battleVersion: number;
}

export function ArchivePage({ units, part2, runId, battleVersion }: Props) {
  const data = useReference();
  const nav = useNav();
  const [showStoryClasses] = useSpoiler("storyClasses");
  const tab: Tab = TABS.includes(nav.route.tab as Tab) ? (nav.route.tab as Tab) : "characters";
  const counts: Record<Tab, number | undefined> = {
    characters: data?.characters.length,
    crests: data?.crests.length,
    battalions: data ? (data.battalions ?? []).filter(isPlayable).length : undefined,
    gambits: data ? gambitsOf(data.battalions ?? []).length : undefined,
    ...classesTabCounts(data, showStoryClasses),
  };
  const listTab = tab === "characters" || tab === "crests" || tab === "battalions" || tab === "gambits";
  return (
    <div className={`ref-page archive-page${listTab ? " list-page" : " classes-page"} archive-${tab}`}>
      <PageHeader
        title="Archive"
        tabs={TABS.map((id) => ({ id, label: LABEL[id], count: counts[id] }))}
        tab={tab}
        onTab={(t) => nav.go({ page: "archive", tab: t })}
      />
      {!data ? (
        <Loading />
      ) : tab === "characters" ? (
        <CharacterTable data={data} units={units} part2={part2} />
      ) : tab === "crests" ? (
        <CrestTable data={data} units={units} part2={part2} />
      ) : tab === "battalions" ? (
        <BattalionTable data={data} units={units} runId={runId} />
      ) : tab === "gambits" ? (
        <GambitTable data={data} units={units} />
      ) : (
        <ClassesView tab={tab} data={data} units={units} part2={part2} runId={runId} battleVersion={battleVersion} />
      )}
    </div>
  );
}

const BATTALION_SORT = ["id", "name", "authority", "endurance"] as const;
type BattalionSort = (typeof BATTALION_SORT)[number];

/** Every battalion in the import, the Authority it needs, and who in the run leads it or could. */
function BattalionTable({ data, units, runId }: { data: ReferenceData; units: Unit[]; runId: string | null }) {
  const nav = useNav();
  const leaders = useMemo(() => leadersByBattalion(units), [units]);
  const runLoaded = units.length > 0;
  // A column of dashes says nothing: it shows once somebody leads a battalion.
  const runColumn = leaders.size > 0;
  // ?q=compare is the Compare window, not a search.
  const search = nav.route.q === COMPARE_QUERY ? "" : nav.route.q ?? "";
  const [filter, setFilter] = useState(search);
  const fresh = Boolean(search);
  const [maximumRank, setMaximumRank] = useKept<BattalionRank | null>("divine-pulse-archive-battalions-rank",
    (raw) => readKeptOne<BattalionRank | null>(raw, BATTALION_RANKS, null), fresh);
  const { sort, header } = useSort<BattalionSort>({ key: "id", dir: 1 }, ["id", "name", "authority"],
    { key: "divine-pulse-archive-battalions-sort", columns: BATTALION_SORT });
  const list = useMemo(() => (data.battalions ?? []).filter(isPlayable), [data.battalions]);
  const at = { page: "archive" as const, tab: "battalions", ...(nav.route.id ? { id: nav.route.id } : {}) };
  const comparing = useComparing(gearPicksKey("battalions", runId), list.map(battalionPick), { ...at, q: COMPARE_QUERY }, at);
  // Imports read before the rank was kept have none: the column, filter and Can lead line stay hidden until a reprocess.
  const hasAuthority = list.some((b) => b.authority);
  const limit = hasAuthority ? maximumRank : null;
  const sortValue = (b: (typeof list)[number], at: number): number | string =>
    sort.key === "name" ? b.name : sort.key === "authority" ? authorityOrder(b.authority) : sort.key === "endurance" ? b.endurance : b.id ?? at;
  const rows = list
    .map((b, at) => ({ b, at }))
    .filter(({ b }) => withinAuthority(b.authority, limit) && searchMatches(filter, b.name, b.description, b.gambit?.name ?? ""))
    .sort((x, y) => compareValues(sortValue(x.b, x.at), sortValue(y.b, y.at)) * sort.dir || x.at - y.at)
    .map(({ b }) => b);
  if (!list.length) {
    return (
      <div className="archive-empty">
        <Icon name={CONCEPT_ICON.battalion} />
        <p>Battalions come from your imported game files, and this import has none. Import your game again on the Game files page in Settings.</p>
      </div>
    );
  }
  // A battalion opened from a link shows even when a kept filter leaves it out of the list.
  const current = list.find((b) => b.name === nav.route.id) ?? rows[0];
  const select = (name: string) => nav.go({ page: "archive", tab: "battalions", id: name });
  const toolbar = (
    <div className="toolbar">
      <SearchBox placeholder="Search battalions" value={filter} onChange={setFilter} />
      {hasAuthority && (
        <FilterMenu
          count={Number(limit !== null)}
          onClear={() => { const was = maximumRank; setMaximumRank(null); return () => setMaximumRank(was); }}
          chips={limit !== null && <FilterChip onClear={() => setMaximumRank(null)}>Up to Authority {limit}</FilterChip>}
        >
          <fieldset className="checklist weapon-rank-filter">
            <legend>Authority<button type="button" className="checklist-clear" onClick={() => setMaximumRank(null)} disabled={limit === null}>Any</button></legend>
            <StepSlider bare label="Highest Authority rank needed" stops={BATTALION_RANKS.length + 1} value={limit === null ? BATTALION_RANKS.length : BATTALION_RANKS.indexOf(limit)} onChange={(at) => setMaximumRank(BATTALION_RANKS[at] ?? null)} valueText={limit === null ? "Any rank" : `Up to rank ${limit}`} />
            <output className="rank-threshold" aria-live="polite">{limit === null ? "Any rank" : `Up to rank ${limit}`}</output>
          </fieldset>
        </FilterMenu>
      )}
      <CompareButton comparing={comparing} title="The ticked battalions side by side" />
      <span className="muted small">{rows.length} battalions</span>
    </div>
  );
  const compareWindow = nav.route.q === COMPARE_QUERY && <CompareBattalionsWindow comparing={comparing} battalions={list} units={units} />;
  if (!rows.length) return <>{toolbar}{compareWindow}<NoMatches what="battalions" onReset={() => { setFilter(""); setMaximumRank(null); }} /></>;
  const able = canLead(units, current.authority);
  const ledBy = leaders.get(current.name);
  return (
    <MasterDetail
      wide
      detail={
        <DetailCard
          title={current.name}
          icon={current.icon ? <GameImage imported={current.icon} className="bp-icon sm" alt="" /> : undefined}
          label={`${current.name} battalion reference`}
          actions={
            <IconButton
              icon={CONCEPT_ICON.compare}
              onClick={() => comparing.open(battalionPick(current))}
              disabled={comparing.blocked(battalionPick(current))}
              label={compareLabel(comparing, battalionPick(current), current.name, "battalions")}
            />
          }
        >
          <div className="archive-battalion-meta">
            <ScopeTag scope="reference" />
            {current.authority && <span className="muted small" title="The Authority rank a unit needs to lead this battalion">Needs Authority {current.authority}</span>}
          </div>
          <BattalionPanel name={current.name} scope="reference" />
          {runLoaded && (ledBy || current.authority) && (
            <div className="class-run">
              <h4 className="sub-title">This run</h4>
              <dl className="class-run-list">
                {ledBy && <><dt>Led by</dt><dd><RunNames who={ledBy} /></dd></>}
                {current.authority && <><dt>Can lead</dt><dd>{able.length ? <RunNames who={able} /> : <span className="muted">Nobody yet</span>}</dd></>}
              </dl>
            </div>
          )}
        </DetailCard>
      }
    >
      {toolbar}
      <div className="table-wrap">
        <table className="units ref-table battalion-table">
          <thead>
            <tr>
              <CompareHead />
              {header("name", "Battalion", { className: "left" })}
              {hasAuthority && header("authority", "Rank", { title: "The Authority rank a unit needs to lead it. Click to sort." })}
              {header("endurance", "End", { title: "Endurance, from your imported game files. Click to sort." })}
              <th className="left">Gambit</th>
              {runColumn && <th className="left" title="Who in the run leads it, as the game was last read">This run</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              return (
                <tr
                  key={b.id ?? b.name}
                  className={current.name === b.name ? "selected" : ""}
                  onClick={() => select(b.name)}
                  tabIndex={0}
                  aria-selected={current.name === b.name}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select(b.name))}
                >
                  <CompareTick comparing={comparing} pick={battalionPick(b)} name={b.name} what="battalions" />
                  <td className="left name-cell">
                    <div className="who">
                      {b.icon ? <GameImage imported={b.icon} className="bp-icon sm" alt="" /> : null}
                      <span className="who-name">{b.name}</span>
                    </div>
                  </td>
                  {hasAuthority && <td className="rank-cell"><RankIcon rank={b.authority} /></td>}
                  <td className="num">{b.endurance || "—"}</td>
                  <td className="left small">{b.gambit?.name ?? <span className="muted" title="Not in your imported game files yet">—</span>}</td>
                  {runColumn && <RunWhoCell who={leaders.get(b.name)} />}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {compareWindow}
    </MasterDetail>
  );
}
