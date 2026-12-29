/**
 * The Archive's Gambits tab: each gambit once, with every battalion that carries it, the Authority each needs and who
 * in the loaded run leads one. Everything comes from the imported game files (data/battalions.json).
 */
import { Fragment, useMemo, useState } from "react";
import type { Unit } from "../../api";
import { useNav } from "../../nav";
import { searchMatches } from "../../fuzzy";
import type { ReferenceData } from "../../reference/types";
import { gambitsOf, type GambitEntry } from "../../reference/gambits";
import { DetailCard, MasterDetail } from "../layout";
import { Icon } from "../Icon";
import { NoMatches, SearchBox, compareValues, useSort } from "../common";
import { CONCEPT_ICON } from "../../icons/concepts";
import { GameImage } from "../GameImage";
import { ScopeTag } from "../character/CharacterHero";
import { GambitHalf } from "../character/Battalion";
import { BattalionLink, UnitLink } from "../Links";
import { leadersByBattalion } from "../../archiveRun";
import { authorityOrder } from "../../reference/battalionAuthority";

const GAMBIT_SORT = ["order", "name", "might", "hit", "uses", "battalions"] as const;
type GambitSort = (typeof GAMBIT_SORT)[number];

/** A number the game files may not have yet: missing ones sort last. */
const known = (n: number | undefined) => n ?? -Infinity;

export function GambitTable({ data, units }: { data: ReferenceData; units: Unit[] }) {
  const nav = useNav();
  const leaders = useMemo(() => leadersByBattalion(units), [units]);
  const runLoaded = units.length > 0;
  const [filter, setFilter] = useState(nav.route.q ?? "");
  const { sort, header } = useSort<GambitSort>({ key: "order", dir: 1 }, ["order", "name"],
    { key: "divine-pulse-archive-gambits-sort", columns: GAMBIT_SORT });
  const list = gambitsOf(data.battalions ?? []);
  const sortValue = (e: GambitEntry, at: number): number | string => {
    const g = e.gambit;
    switch (sort.key) {
      case "name": return g.name;
      case "might": return known(g.might);
      case "hit": return known(g.hit);
      case "uses": return known(g.uses);
      case "battalions": return e.battalions.length;
      default: return at;
    }
  };
  const rows = list
    .map((e, at) => ({ e, at }))
    .filter(({ e }) => searchMatches(filter, e.gambit.name, e.gambit.description, ...e.battalions.map((b) => b.name)))
    .sort((x, y) => compareValues(sortValue(x.e, x.at), sortValue(y.e, y.at)) * sort.dir || x.at - y.at)
    .map(({ e }) => e);
  if (!list.length) {
    return (
      <div className="archive-empty">
        <Icon name={CONCEPT_ICON.battalion} />
        <p>Gambits come with the battalions in your imported game files, and this import has none. Import your game again on the Game files page in Settings.</p>
      </div>
    );
  }
  const current = rows.find((e) => e.key === nav.route.id) ?? rows[0];
  const select = (key: string) => nav.go({ page: "archive", tab: "gambits", id: key });
  const toolbar = (
    <div className="toolbar">
      <SearchBox placeholder="Search gambits or battalions" value={filter} onChange={setFilter} />
      <span className="muted small">{rows.length} gambits</span>
    </div>
  );
  if (!current) return <>{toolbar}<NoMatches what="gambits" onReset={() => setFilter("")} /></>;
  const hasAuthority = current.battalions.some((b) => b.authority);
  const carriers = [...current.battalions].sort((a, b) => authorityOrder(a.authority) - authorityOrder(b.authority));
  return (
    <MasterDetail
      wide
      detail={
        <DetailCard
          title={current.gambit.name}
          icon={current.gambit.icon ? <GameImage imported={current.gambit.icon} className="bp-icon sm" alt="" /> : undefined}
          label={`${current.gambit.name} gambit reference`}
        >
          <div className="archive-battalion-meta">
            <ScopeTag scope="reference" />
            {current.versions > 1 && (
              <span className="muted small" title="Battalions carry gambits of this name whose numbers or areas differ, so each version has its own entry">
                One of {current.versions} versions of {current.gambit.name}
              </span>
            )}
          </div>
          <div className="bp-dossier archive-gambit">
            <div className="bp" aria-label={`${current.gambit.name} gambit`}>
              <GambitHalf gambit={current.gambit} linked={false} />
            </div>
          </div>
          <h4 className="sub-title">Carried by {current.battalions.length === 1 ? "1 battalion" : `${current.battalions.length} battalions`}</h4>
          <div className="table-wrap">
            <table className="units ref-table battalion-table gambit-carriers">
              <thead>
                <tr>
                  <th className="left">Battalion</th>
                  {hasAuthority && <th title="The Authority rank a unit needs to lead it">Authority</th>}
                  <th title="Endurance, from your imported game files">End</th>
                  {runLoaded && <th className="left" title="Who in the run leads it, as the game was last read">This run</th>}
                </tr>
              </thead>
              <tbody>
                {carriers.map((b) => (
                  <tr key={b.id ?? b.name}>
                    <td className="left name-cell">
                      <div className="who">
                        {b.icon ? <GameImage imported={b.icon} className="bp-icon sm" alt="" /> : null}
                        <BattalionLink name={b.name} />
                      </div>
                    </td>
                    {hasAuthority && <td className="num">{b.authority ?? <span className="muted">—</span>}</td>}
                    <td className="num">{b.endurance || "—"}</td>
                    {runLoaded && (
                      <td className="left small">
                        {leaders.get(b.name)?.map((u, i) => <Fragment key={u.key}>{i > 0 && ", "}<UnitLink unitKey={u.key} name={u.name} /></Fragment>)
                          ?? <span className="muted">—</span>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DetailCard>
      }
    >
      {toolbar}
      <div className="table-wrap">
        <table className="units ref-table battalion-table gambit-table">
          <thead>
            <tr>
              {header("name", "Gambit", { className: "left" })}
              {header("might", "Mt", { title: "Might, from your imported game files. Click to sort." })}
              {header("hit", "Hit", { title: "Hit, from your imported game files. Click to sort." })}
              {header("uses", "Uses", { title: "Uses per battle. Click to sort." })}
              {header("battalions", "Battalions", { title: "How many battalions carry it. Click to sort." })}
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr
                key={e.key}
                className={current.key === e.key ? "selected" : ""}
                onClick={() => select(e.key)}
                tabIndex={0}
                aria-selected={current.key === e.key}
                onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), select(e.key))}
              >
                <td className="left name-cell">
                  <div className="who">
                    {e.gambit.icon ? <GameImage imported={e.gambit.icon} className="bp-icon sm" alt="" /> : null}
                    <span className="who-name">{e.gambit.name}</span>
                    {e.versions > 1 && <span className="muted small" title="Battalions carry differing versions of this gambit">({e.battalions[0].name})</span>}
                  </div>
                </td>
                <td className="num">{e.gambit.might ?? <span className="muted">—</span>}</td>
                <td className="num">{e.gambit.hit ?? <span className="muted">—</span>}</td>
                <td className="num">{e.gambit.uses ?? <span className="muted">—</span>}</td>
                <td className="num">{e.battalions.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </MasterDetail>
  );
}
