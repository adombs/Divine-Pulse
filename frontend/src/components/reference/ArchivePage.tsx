/**
 * The Archive: the game's reference in one place. Characters, Crests, Battalions and their Gambits (who and what you
 * field), then Classes and gear. Everything here is general: the same in every run; the run's own units are on the Roster.
 */
import { Fragment, useMemo, useState } from "react";
import type { Unit } from "../../api";
import { useNav } from "../../nav";
import { useSpoiler } from "../../spoilers";
import { searchMatches } from "../../fuzzy";
import { useReference } from "../../reference/types";
import type { ReferenceData } from "../../reference/types";
import { DetailCard, MasterDetail, PageHeader } from "../layout";
import { FilterChip, FilterMenu, Loading, NoMatches, SearchBox, compareValues, useSort } from "../common";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { CharacterTable, CrestTable } from "./CharactersPage";
import { ClassesView, classesTabCounts } from "./ClassesPage";
import type { ClassesTab } from "./ClassesPage";
import { BattalionPanel } from "../character/Battalion";
import { GameImage } from "../GameImage";
import { ScopeTag } from "../character/CharacterHero";
import { UnitLink } from "../Links";
import { leadersByBattalion } from "../../archiveRun";
import { BATTALION_RANKS, authorityOrder, canLead, withinAuthority, type BattalionRank } from "../../reference/battalionAuthority";
import { readKeptOne, useKept } from "../../keptChoices";
import { StepSlider } from "../Slider";
import { GambitTable } from "./GambitsTab";
import { gambitsOf } from "../../reference/gambits";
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
    battalions: data ? data.battalions?.length ?? 0 : undefined,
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
        <BattalionTable data={data} units={units} />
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
function BattalionTable({ data, units }: { data: ReferenceData; units: Unit[] }) {
  const nav = useNav();
  const leaders = useMemo(() => leadersByBattalion(units), [units]);
  const runLoaded = units.length > 0;
  const [filter, setFilter] = useState(nav.route.q ?? "");
  const fresh = Boolean(nav.route.q);
  const [maximumRank, setMaximumRank] = useKept<BattalionRank | null>("divine-pulse-archive-battalions-rank",
    (raw) => readKeptOne<BattalionRank | null>(raw, BATTALION_RANKS, null), fresh);
  const { sort, header } = useSort<BattalionSort>({ key: "id", dir: 1 }, ["id", "name", "authority"],
    { key: "divine-pulse-archive-battalions-sort", columns: BATTALION_SORT });
  const list = data.battalions ?? [];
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
  const current = rows.find((b) => b.name === nav.route.id) ?? rows[0];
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
      <span className="muted small">{rows.length} battalions</span>
    </div>
  );
  if (!current) return <>{toolbar}<NoMatches what="battalions" onReset={() => { setFilter(""); setMaximumRank(null); }} /></>;
  const able = canLead(units, current.authority);
  return (
    <MasterDetail
      wide
      detail={
        <DetailCard
          title={current.name}
          icon={current.icon ? <GameImage imported={current.icon} className="bp-icon sm" alt="" /> : undefined}
          label={`${current.name} battalion reference`}
        >
          <div className="archive-battalion-meta">
            <ScopeTag scope="reference" />
            {current.authority && <span className="muted small" title="The Authority rank a unit needs to lead this battalion">Needs Authority {current.authority}</span>}
          </div>
          {runLoaded && (
            <p className="archive-run-line">
              <span className="expand-label">This run</span>
              {leaders.has(current.name)
                ? <span>Led by {leaders.get(current.name)!.map((u, i) => <Fragment key={u.key}>{i > 0 && ", "}<UnitLink unitKey={u.key} name={u.name} /></Fragment>)}</span>
                : <span className="muted">Nobody in this run leads it.</span>}
            </p>
          )}
          {runLoaded && current.authority && (
            <p className="archive-run-line">
              <span className="expand-label">Can lead</span>
              {able.length
                ? <span>{able.map((u, i) => <Fragment key={u.key}>{i > 0 && ", "}<UnitLink unitKey={u.key} name={u.name} /></Fragment>)}</span>
                : <span className="muted">Nobody in this run has Authority {current.authority} yet.</span>}
            </p>
          )}
          <BattalionPanel name={current.name} scope="reference" />
        </DetailCard>
      }
    >
      {toolbar}
      <div className="table-wrap">
        <table className="units ref-table battalion-table">
          <thead>
            <tr>
              {header("name", "Battalion", { className: "left" })}
              {hasAuthority && header("authority", "Authority", { title: "The Authority rank a unit needs to lead it. Click to sort." })}
              {header("endurance", "End", { title: "Endurance, from your imported game files. Click to sort." })}
              <th className="left">Gambit</th>
              {runLoaded && <th className="left" title="Who in the run leads it, as the game was last read">This run</th>}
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
                  <td className="left name-cell">
                    <div className="who">
                      {b.icon ? <GameImage imported={b.icon} className="bp-icon sm" alt="" /> : null}
                      <span className="who-name">{b.name}</span>
                    </div>
                  </td>
                  {hasAuthority && <td className="num">{b.authority ?? <span className="muted">—</span>}</td>}
                  <td className="num">{b.endurance || "—"}</td>
                  <td className="left small">{b.gambit?.name ?? <span className="muted" title="Not in your imported game files yet">—</span>}</td>
                  {runLoaded && <td className="left small">{leaders.get(b.name)?.map((u) => u.name).join(", ") ?? <span className="muted">—</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </MasterDetail>
  );
}
