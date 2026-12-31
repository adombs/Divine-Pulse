/** The Archive's other tabs beside Classes (ClassesPage.tsx): Combat Arts, Abilities, Magic, Weapons and Items, with who in the run has each. */
import { CONCEPT_ICON } from "../../icons/concepts";
import { isStoryClass } from "../../reference/links";
import { Fragment, useMemo, useState, type KeyboardEvent } from "react";
import type { Unit } from "../../api";
import { characterPortraitKey } from "../../portraits";
import { useNav } from "../../nav";
import { normalize, searchMatches } from "../../fuzzy";
import { PeopleFilterChips, PeopleFilterFields, usePeopleFilterCount } from "../PeopleFilters";
import { CharLink, ClassLink, ItemLink, LinkedDescription, UnitLink } from "../Links";
import { carriersByName, carriersText, carrierUses, learnersByName } from "../../archiveRun";
import { tidyAbility } from "../../appearance";
import { RunNames, RunWhoCell } from "./RunWho";
import { COMPARE_QUERY } from "../../classComparison";
import { gearPicksKey } from "../../gearComparison";
import { CompareWeaponsWindow } from "./CompareGear";
import { CompareButton, CompareHead, compareLabel, CompareTick, useComparing } from "./compareControls";
import { Icon } from "../Icon";
import { SkillIcon } from "../SkillIcon";
import { RankIcon } from "../RankIcon";
import { FilterLabel, SkillFilterLabel } from "../FilterLabel";
import { StepSlider } from "../Slider";
import { WEAPON_RANKS, withinWeaponRank, type WeaponRank } from "../../reference/weaponRanks";
import { readKeptList, readKeptOne, useKept } from "../../keptChoices";
import { Character, CombatArt, Magic, ReferenceData, SKILL_LABEL, SkillKey } from "../../reference/types";
import { KeyPortrait } from "../ui";
import { AbilityIcon, ArtIcon, ItemIcon, RefIcon, SpellIcon, WeaponIcon } from "../../reference/icons";
import { useSpoiler } from "../../spoilers";
import { CheckChips, CheckList, FilterMenu, FilterChip, NoMatches, RefLink, RowCaret, SearchBox, useSort } from "../common";
import { compareValues } from "./classViews";

/** The shared people filters, so the Who tab can be narrowed (e.g. to the current run) without leaving it. */
export function WhoFilters() {
  const [count, clear] = usePeopleFilterCount();
  return (
    <div className="toolbar who-filters">
      <FilterMenu label="Filter people" count={count} onClear={clear} chips={<PeopleFilterChips />}>
        <PeopleFilterFields />
      </FilterMenu>
    </div>
  );
}

export function PeopleRow({ people, part2, skills }: { people: Character[]; part2: boolean; skills?: SkillKey[] }) {
  const nav = useNav();
  return (
    <div className="people unit-grid">
      {people.map((ch) => (
        <RefLink key={ch.key} onClick={() => nav.go({ page: "archive", tab: "characters", id: ch.key })} title={`Open ${ch.name} in the Archive`}>
          <span className="person">
            <KeyPortrait portraitKey={characterPortraitKey(ch.key)} name={ch.name} part2={part2} size={72} />
            <span className="person-name">{ch.name}</span>
            {skills && (
              <span className="person-apt">
                {skills.map((s) => (
                  <SkillIcon key={s} skill={s} aptitude={ch.skills[s].aptitude} />
                ))}
              </span>
            )}
          </span>
        </RefLink>
      ))}
    </div>
  );
}

/** A row that opens to show more: by click, or with Enter or Space while it has the focus (not a link inside it). */
function expandableRow(open: boolean, toggle: () => void) {
  return {
    className: `expandable${open ? " open" : ""}`,
    tabIndex: 0,
    "aria-expanded": open,
    onClick: toggle,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      toggle();
    },
  };
}

export function ArtsTable({ data, units, initial }: { data: ReferenceData; units: Unit[]; initial: string }) {
  const [showStoryClasses] = useSpoiler("storyClasses");
  // Who in the run has each art; the column and filter only show while a run with learned arts is loaded.
  const learned = useMemo(() => learnersByName(units, "art"), [units]);
  const runRead = units.some((u) => u.learned_arts !== undefined);
  const [inRunKept, setInRun] = useKept(ARCHIVE_FILTERS.artsInRun, (raw) => readKeptList(raw, ["run"]), Boolean(initial));
  const inRun = runRead && inRunKept.includes("run");
  const runOptions = [["run", <FilterLabel key="run" icon={CONCEPT_ICON.art}>Learned in this run</FilterLabel>] as const];
  const weaponNames = [...new Set(data.combat_arts.map((a) => a.weapon))];
  // The filters are kept between visits; an art opened from a link starts with none.
  const [weapons, setWeapons] = useKept(ARCHIVE_FILTERS.arts, (raw) => readKeptList(raw, weaponNames), Boolean(initial));
  const [filter, setFilter] = useState(initial);
  // Opened from a link to one art: show its row expanded.
  const [open, setOpen] = useState<string | null>(() => {
    const hit = data.combat_arts.find((a) => a.name.toLowerCase() === initial.toLowerCase());
    return hit ? hit.name + hit.weapon : null;
  });
  const { sort, header } = useSort<"name" | "weapon" | "might" | "hit" | "crit" | "cost">({ key: "weapon", dir: 1 }, ["name", "weapon"],
    { key: "divine-pulse-archive-arts-sort", columns: ["name", "weapon", "might", "hit", "crit", "cost"] });
  const weaponOptions = weaponNames.map((w) => [w, <SkillFilterLabel key={w} label={w} />] as const);

  // Who learns each art: characters (by skill rank), a class mastery, or a budding talent.
  type Learner = { who: string; how: string; skill?: SkillKey; rank?: string; charKey?: string; className?: string };
  const learners = useMemo(() => {
    const m = new Map<string, Learner[]>();
    const add = (art: string, l: Learner) => m.set(art, [...(m.get(art) ?? []), l]);
    for (const c of data.classes) if ((showStoryClasses || !isStoryClass(c.name)) && c.mastery_art) add(c.mastery_art, { who: c.name, how: "mastery", className: c.name });
    for (const ch of data.characters)
      for (const a of ch.arts) add(a.name, { who: ch.name, how: `${a.skill ? SKILL_LABEL[a.skill] + " " : ""}${a.rank}`, skill: a.skill || undefined, rank: a.rank, charKey: ch.key });
    for (const ch of data.characters) if (ch.budding) add(ch.budding.unlock, { who: ch.name, how: "budding talent", charKey: ch.key });
    return m;
  }, [data]);
  const learnerText = (name: string) => (learners.get(name) ?? []).map((l) => `${l.who} ${l.how}`);

  const order = new Map(data.combat_arts.map((a, i) => [a.name + a.weapon, i]));
  const numOf = (s: string) => (s && /^-?\d+/.test(s) ? parseInt(s, 10) : -999);
  const rows = data.combat_arts
    .filter((a) => (!weapons.length || weapons.includes(a.weapon)) && (!inRun || learned.has(a.name)) && searchMatches(filter, a.name, a.description, ...learnerText(a.name)))
    .sort((a, b) => {
      const v = (x: CombatArt): number | string =>
        sort.key === "name" ? x.name : sort.key === "weapon" ? order.get(x.name + x.weapon)! : numOf(x[sort.key]);
      return compareValues(v(a), v(b)) * sort.dir || order.get(a.name + a.weapon)! - order.get(b.name + b.weapon)!;
    });

  return (
    <>
      <div className="toolbar">
        <SearchBox placeholder="Search art, effect, who learns it" value={filter} onChange={setFilter} />
        <FilterMenu
          count={weapons.length + Number(inRun)}
          onClear={() => { const [was, wasInRun] = [weapons, inRunKept]; setWeapons([]); setInRun([]); return () => { setWeapons(was); setInRun(wasInRun); }; }}
          chips={<><CheckChips options={weaponOptions} value={weapons} onChange={setWeapons} />{inRun && <FilterChip onClear={() => setInRun([])}>Learned in this run</FilterChip>}</>}
        >
          <CheckList label="Weapon" columns={2} options={weaponOptions} value={weapons} onChange={setWeapons} />
          {runRead && <CheckList label="This run" options={runOptions} value={inRun ? ["run"] : []} onChange={setInRun} />}
        </FilterMenu>
        <span className="muted small">{rows.length} arts</span>
      </div>
      <div className="table-wrap">
        <table className="units ref-table plain">
          <thead>
            <tr>
              {header("name", "Art", { className: "left" })}
              {header("weapon", "Weapon", { className: "left weapon-cell", title: "Sort by weapon" })}
              {header("might", "Mt")}
              {header("hit", "Hit")}
              {header("crit", "Crit")}
              <th title="Range">Rng</th>
              {header("cost", "Cost", { title: "Sort by durability cost" })}
              <th className="left">Effect</th>
              {runRead && <th className="left" title="The run's living units who have learned it, as the game was last read">This run</th>}
              <th aria-label="Expand" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const id = a.name + a.weapon;
              const isOpen = open === id;
              const who = learners.get(a.name) ?? [];
              return (
                <Fragment key={id}>
              <tr {...expandableRow(isOpen, () => setOpen(isOpen ? null : id))}>
                <td className="left name-cell">
                  <ArtIcon name={a.name} weapon={false} />
                  {a.name}
                </td>
                <td className="left weapon-cell">
                  <WeaponIcon weapon={a.weapon} />
                </td>
                <td className="num">{a.might || "·"}</td>
                <td className="num">{a.hit || "·"}</td>
                <td className="num">{a.crit || "·"}</td>
                <td className="num">{a.range || "·"}</td>
                <td className="num">{a.cost || "·"}</td>
                <td className="left wrap">{a.description ? <LinkedDescription text={a.description} /> : <span className="muted">?</span>}</td>
                {runRead && <RunWhoCell who={learned.get(a.name)} />}
                <td className="chevron" aria-hidden>
                  <RowCaret open={isOpen} />
                </td>
              </tr>
              {isOpen && (
                <tr className="expand-row">
                  <td colSpan={9 + Number(runRead)}>
                    {(who.length > 0 || !learned.has(a.name)) && <span className="expand-label">Learned by</span>}
                    {who.length ? (
                      <span className="chip-list">
                        {who.map((l) => (
                          <span key={l.who + l.how} className="item-chip">
                            {l.charKey ? <CharLink charKey={l.charKey}>{l.who}</CharLink> : l.className ? <ClassLink name={l.className}>{l.who}</ClassLink> : l.who}{" "}
                            <span className="muted" title={l.how}>
                              {l.skill ? (
                                <>
                                  <SkillIcon skill={l.skill} /> <RankIcon rank={l.rank} />
                                </>
                              ) : (
                                l.how
                              )}
                            </span>
                          </span>
                        ))}
                      </span>
                    ) : !learned.has(a.name) && (
                      <span className="muted">No unit or class learns it by rank.</span>
                    )}
                    {learned.has(a.name) && <div className="archive-run-line"><span className="expand-label">This run</span><RunNames who={learned.get(a.name)!} /></div>}
                  </td>
                </tr>
              )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <NoMatches
            what="combat arts"
            onReset={() => {
              setFilter("");
              setWeapons([]);
              setInRun([]);
            }}
          />
        )}
      </div>
    </>
  );
}

const KINDS = [
  ["class", <FilterLabel key="class" icon={CONCEPT_ICON.classes}>Class</FilterLabel>],
  ["skill", <FilterLabel key="skill" icon={CONCEPT_ICON.weapon}>Skill</FilterLabel>],
  ["personal", <FilterLabel key="personal" icon={CONCEPT_ICON.characters}>Personal</FilterLabel>],
] as const;
const KIND_LABEL = { class: "Class", skill: "Skill", personal: "Personal" } as const;
const MAGIC_SCHOOLS = ["Black", "Dark", "White"] as const;

// Where each Archive list keeps its filters. The search starts empty, and an entry opened from a link starts unfiltered.
const ARCHIVE_FILTERS = {
  arts: "divine-pulse-archive-arts-weapons",
  abilities: "divine-pulse-archive-abilities-kinds",
  magic: "divine-pulse-archive-magic-schools",
  weaponTypes: "divine-pulse-archive-weapons-types",
  weaponRank: "divine-pulse-archive-weapons-rank",
  items: "divine-pulse-archive-items-kinds",
  inRun: "divine-pulse-archive-gear-in-run",
  artsInRun: "divine-pulse-archive-arts-in-run",
  abilitiesInRun: "divine-pulse-archive-abilities-in-run",
} as const;

export function AbilitiesTable({ data, units, initial }: { data: ReferenceData; units: Unit[]; initial: string }) {
  const [filter, setFilter] = useState(initial);
  // Who in the run has each ability, by its tidied name; shown while a run with learned abilities is loaded.
  const learned = useMemo(() => learnersByName(units, "ability", tidyAbility), [units]);
  const runRead = units.some((u) => u.learned_abilities !== undefined);
  const [inRunKept, setInRun] = useKept(ARCHIVE_FILTERS.abilitiesInRun, (raw) => readKeptList(raw, ["run"]), Boolean(initial));
  const inRun = runRead && inRunKept.includes("run");
  const runOptions = [["run", <FilterLabel key="run" icon={CONCEPT_ICON.ability}>Learned in this run</FilterLabel>] as const];
  const whoHas = (name: string) => learned.get(tidyAbility(name));
  const [kinds, setKinds] = useKept(ARCHIVE_FILTERS.abilities, (raw) => readKeptList(raw, KINDS.map(([k]) => k)), Boolean(initial));
  const { sort, header } = useSort<"name" | "kind">({ key: "name", dir: 1 }, ["name", "kind"], { key: "divine-pulse-archive-abilities-sort", columns: ["name", "kind"] });
  // Leave out what a player never meets: unused entries and abilities only enemies have.
  const usable = (a: { description: string }) =>
    !/^on hold$/i.test(a.description);
  const classAbilities = useMemo(() => new Set(data.classes.flatMap((c) => [...c.abilities, c.mastery_ability])), [data]);
  const kindOf = (a: { name: string }) =>
    data.characters.some((c) => c.personal.some((p) => p.name === a.name)) ? "personal" : classAbilities.has(a.name) ? "class" : data.characters.some((c) => c.budding?.unlock === a.name || c.abilities.some((v) => v.name === a.name)) ? "skill" : "";
  const q = normalize(filter);
  const rows = data.abilities
    .filter(usable)
    .filter((a) => (!kinds.length || kinds.includes(kindOf(a) as never)) && (!inRun || !!whoHas(a.name)) && searchMatches(filter, a.name, a.description))
    // An exact name match (from a link) comes first.
    .sort(
      (a, b) =>
        Number(normalize(b.name) === q) - Number(normalize(a.name) === q) ||
        compareValues(sort.key === "name" ? a.name : kindOf(a), sort.key === "name" ? b.name : kindOf(b)) * sort.dir,
    );
  return (
    <>
      <div className="toolbar">
        <SearchBox placeholder="Search ability, effect, source" value={filter} onChange={setFilter} />
        <FilterMenu
          count={kinds.length + Number(inRun)}
          onClear={() => { const [was, wasInRun] = [kinds, inRunKept]; setKinds([]); setInRun([]); return () => { setKinds(was); setInRun(wasInRun); }; }}
          chips={<><CheckChips options={KINDS} value={kinds} onChange={setKinds} />{inRun && <FilterChip onClear={() => setInRun([])}>Learned in this run</FilterChip>}</>}
        >
          <CheckList label="Obtainable By" options={KINDS} value={kinds} onChange={setKinds} />
          {runRead && <CheckList label="This run" options={runOptions} value={inRun ? ["run"] : []} onChange={setInRun} />}
        </FilterMenu>
        <span className="muted small">{rows.length} abilities</span>
      </div>
      <div className="table-wrap">
        <table className="units ref-table plain">
          <thead>
            <tr>
              {header("name", "Ability", { className: "left" })}
              <th className="left">Effect</th>
              {header("kind", "Obtainable By", { className: "left" })}
              {runRead && <th className="left" title="The run's living units who have it, as the game was last read">This run</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.name} className={normalize(a.name) === q ? "match" : ""}>
                <td className="left name-cell">
                  <AbilityIcon name={a.name} />
                  {a.name}
                </td>
                <td className="left wrap"><LinkedDescription text={a.description} /></td>
                <td className="left kind-cell">{KIND_LABEL[kindOf(a) as keyof typeof KIND_LABEL] || "—"}</td>
                {runRead && <RunWhoCell who={whoHas(a.name)} linked />}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <NoMatches what="abilities" onReset={() => { setFilter(""); setKinds([]); setInRun([]); }} />}
      </div>
    </>
  );
}

export function MagicTable({ data, initial }: { data: ReferenceData; initial: string }) {
  const [filter, setFilter] = useState(initial);
  const [schools, setSchools] = useKept<Magic["type"][]>(ARCHIVE_FILTERS.magic, (raw) => readKeptList(raw, MAGIC_SCHOOLS), Boolean(initial));
  const [open, setOpen] = useState<string | null>(initial || null);
  const { sort, header } = useSort<"name" | "type" | "might" | "hit" | "uses">({ key: "name", dir: 1 }, ["name", "type"],
    { key: "divine-pulse-archive-magic-sort", columns: ["name", "type", "might", "hit", "uses"] });
  const rows = data.magic.filter((spell) => (!schools.length || schools.includes(spell.type)) && searchMatches(filter, spell.name, spell.type, spell.effect))
    .sort((a, b) => Number(normalize(b.name) === normalize(filter)) - Number(normalize(a.name) === normalize(filter)) || compareValues(a[sort.key], b[sort.key]) * sort.dir);
  // The game's native selector maps dark-magic skill 7 to sprite 0x203 (exe_tables.item_sprite_id).
  const options = MAGIC_SCHOOLS.map((type) => [type, <span key={type} className="filter-label"><RefIcon src={type === "Dark" ? "images/icons/items-native/203.png" : `images/icons/magic/${type.toLowerCase()}.png`} />{type} magic</span>] as const);
  return <>
    <div className="toolbar">
      <SearchBox placeholder="Search spell, school or effect" value={filter} onChange={setFilter} />
      <FilterMenu count={schools.length} onClear={() => { const was = schools; setSchools([]); return () => setSchools(was); }} chips={<CheckChips options={options} value={schools} onChange={setSchools} />}>
        <CheckList label="School" options={options} value={schools} onChange={setSchools} />
      </FilterMenu>
      <span className="muted small">{rows.length} spells</span>
    </div>
    <div className="table-wrap">
      <table className="units ref-table plain"><thead><tr>
        {header("name", "Spell", { className: "left" })}{header("type", "School", { className: "left" })}
        {header("might", "Mt")}{header("hit", "Hit")}<th>Range</th>{header("uses", "Uses")}<th className="left">Effect</th><th aria-label="Expand" />
      </tr></thead><tbody>{rows.map((spell) => {
        const expanded = open === spell.name;
        const learners = data.characters.flatMap((character) => [...character.spells.reason, ...character.spells.faith].filter((entry) => normalize(entry.name) === normalize(spell.name)).map((entry) => ({ character, rank: entry.rank })));
        return <Fragment key={spell.name}>
          <tr {...expandableRow(expanded, () => setOpen(expanded ? null : spell.name))}>
            <td className="left name-cell"><SpellIcon name={spell.name} />{spell.name}</td><td className="left">{spell.type}</td>
            <td className="num">{spell.might}</td><td className="num">{spell.hit}</td><td>{spell.range}</td><td className="num">{spell.uses}</td>
            <td className="left wrap">{spell.effect ? <LinkedDescription text={spell.effect} /> : "?"}</td><td className="chevron"><RowCaret open={expanded} /></td>
          </tr>
          {expanded && <tr className="expand-row"><td colSpan={8}>
            <span className="expand-label">Learned by</span>
            {learners.length ? <span className="chip-list">{learners.map(({ character, rank }) => <span className="item-chip" key={character.key}><CharLink charKey={character.key}>{character.name}</CharLink> <RankIcon rank={rank} /></span>)}</span> : <span className="muted">No playable character learns this spell.</span>}
          </td></tr>}
        </Fragment>;
      })}</tbody></table>
      {rows.length === 0 && <NoMatches what="spells" onReset={() => { setFilter(""); setSchools([]); }} />}
    </div>
  </>;
}

export function InventoryTable({ data, units, initial, runId = null, weapons = false }: { data: ReferenceData; units: Unit[]; initial: string; runId?: string | null; weapons?: boolean }) {
  const nav = useNav();
  // The window's address is the table's with an id, which no link to a weapon uses, so the search stays as it was.
  const at = { page: "archive" as const, tab: "weapons", ...(nav.route.q ? { q: nav.route.q } : {}) };
  const allWeapons = useMemo(() => data.items.filter((i) => i.kind === "Weapon"), [data.items]);
  const comparing = useComparing(gearPicksKey("weapons", runId), allWeapons.map((w) => w.name), { ...at, id: COMPARE_QUERY }, at);
  const [filter, setFilter] = useState(initial);
  // Who in the run carries each one; the column and filter only show while a run with inventories is loaded.
  const carried = useMemo(() => carriersByName(units), [units]);
  const runRead = units.some((u) => u.inventory);
  const [inRunKept, setInRun] = useKept(ARCHIVE_FILTERS.inRun, (raw) => readKeptList(raw, ["run"]), Boolean(initial));
  const inRun = runRead && inRunKept.includes("run");
  const runOptions = [["run", <FilterLabel key="run" icon={CONCEPT_ICON.weapon}>Carried in this run</FilterLabel>] as const];
  const typeNames = [...new Set(data.items.filter((i) => i.kind === "Weapon").map((i) => i.weapon_type ?? "Other"))].sort();
  const kindNames = [...new Set(data.items.filter((i) => i.kind !== "Weapon").map((i) => i.kind))].sort();
  const fresh = Boolean(initial);
  const [types, setTypes] = useKept(ARCHIVE_FILTERS.weaponTypes, (raw) => readKeptList(raw, typeNames), fresh);
  const [maximumRank, setMaximumRank] = useKept<WeaponRank | null>(ARCHIVE_FILTERS.weaponRank, (raw) => readKeptOne<WeaponRank | null>(raw, WEAPON_RANKS, null), fresh);
  const [kinds, setKinds] = useKept(ARCHIVE_FILTERS.items, (raw) => readKeptList(raw, kindNames), fresh);
  const [open, setOpen] = useState<string | null>(initial || null);
  const typeOptions = typeNames.map((t) => [t, <SkillFilterLabel key={t} label={t} />] as const);
  const kindOptions = kindNames.map((t) => [t, <FilterLabel key={t} icon={t === "Equipment" ? CONCEPT_ICON.equipment : t === "Item" ? CONCEPT_ICON.item : undefined}>{t}</FilterLabel>] as const);
  const sortKeys = weapons ? ["name", "weapon_type", "rank", "might", "hit", "crit", "weight", "range", "uses"] as const : ["name", "kind"] as const;
  const { sort, header } = useSort<(typeof sortKeys)[number]>({ key: "name", dir: 1 }, ["name", "weapon_type", "rank", "range", "kind"] as (typeof sortKeys)[number][],
    { key: weapons ? "divine-pulse-archive-weapons-sort" : "divine-pulse-archive-items-sort", columns: sortKeys });
  const rows = data.items.filter((i) => (i.kind === "Weapon") === weapons &&
    (!weapons || ((!types.length || types.includes(i.weapon_type ?? "Other")) && withinWeaponRank(i.rank, maximumRank))) &&
    (weapons || !kinds.length || kinds.includes(i.kind)) && (!inRun || carried.has(i.name)) && searchMatches(filter, i.name, i.kind, i.weapon_type ?? "", i.rank ?? "", i.effect ?? ""))
    .sort((a, b) => compareValues((a as unknown as Record<string, string | number>)[sort.key] ?? "", (b as unknown as Record<string, string | number>)[sort.key] ?? "") * sort.dir);
  const count = (weapons ? types.length + Number(maximumRank !== null) : kinds.length) + Number(inRun);
  const options = weapons ? typeOptions : kindOptions;
  const selected = weapons ? types : kinds;
  const change = weapons ? setTypes : setKinds;
  // Each tab clears only its own kept filters.
  const clearFilters = () => {
    const [wasTypes, wasRank, wasKinds, wasInRun] = [types, maximumRank, kinds, inRunKept];
    if (weapons) {
      setTypes([]);
      setMaximumRank(null);
    } else setKinds([]);
    setInRun([]);
    return () => {
      if (weapons) {
        setTypes(wasTypes);
        setMaximumRank(wasRank);
      } else setKinds(wasKinds);
      setInRun(wasInRun);
    };
  };
  return <>
    <div className="toolbar"><SearchBox placeholder={weapons ? "Search weapon or effect" : "Search item, equipment or effect"} value={filter} onChange={setFilter} />
      <FilterMenu count={count} onClear={clearFilters} chips={<><CheckChips options={options} value={selected} onChange={change} />{inRun && <FilterChip onClear={() => setInRun([])}>Carried in this run</FilterChip>}{weapons && maximumRank !== null && <FilterChip onClear={() => setMaximumRank(null)}>Up to rank {maximumRank}</FilterChip>}</>}>
        {weapons ? <><CheckList label="Weapon type" columns={2} options={typeOptions} value={types} onChange={setTypes} /><fieldset className="checklist weapon-rank-filter">
          <legend>Weapon rank<button type="button" className="checklist-clear" onClick={() => setMaximumRank(null)} disabled={maximumRank === null}>Any</button></legend>
          <StepSlider bare label="Maximum weapon rank" stops={WEAPON_RANKS.length + 1} value={maximumRank === null ? WEAPON_RANKS.length : WEAPON_RANKS.indexOf(maximumRank)} onChange={(at) => setMaximumRank(WEAPON_RANKS[at] ?? null)} valueText={maximumRank === null ? "Any rank" : `Up to rank ${maximumRank}`} />
          <output className="rank-threshold" aria-live="polite">{maximumRank === null ? "Any rank" : `Up to rank ${maximumRank}`}</output>
        </fieldset></> : <CheckList label="Kind" options={kindOptions} value={kinds} onChange={setKinds} />}
        {runRead && <CheckList label="This run" options={runOptions} value={inRun ? ["run"] : []} onChange={setInRun} />}
      </FilterMenu>{weapons && <CompareButton comparing={comparing} title="The ticked weapons side by side" />}<span className="muted small">{rows.length} {weapons ? "weapons" : "items"}</span>
    </div>
    <div className="table-wrap"><table className="units ref-table plain"><thead><tr>
      {weapons && <CompareHead />}
      {header("name", weapons ? "Weapon" : "Item", { className: "left" })}
      {weapons ? <>{header("weapon_type", "Type", { className: "left" })}{header("rank", "Rank")}{header("might", "Mt")}{header("hit", "Hit")}{header("crit", "Crit")}{header("weight", "Wt")}{header("range", "Range")}{header("uses", "Uses")}</> : header("kind", "Kind", { className: "left" })}
      {runRead && <th className="left" title="The run's living units who carry it, as the game was last read">This run</th>}
      <th aria-label="Expand" />
    </tr></thead><tbody>{rows.map((item) => { const expanded = open === item.name; return <Fragment key={item.name}>
      <tr {...expandableRow(expanded, () => setOpen(expanded ? null : item.name))}>
        {weapons && <CompareTick comparing={comparing} pick={item.name} name={item.name} what="weapons" />}
        <td className="left name-cell"><ItemIcon name={item.name} /><ItemLink name={item.name} /></td>
        {weapons ? <><td className="left">{item.weapon_type}</td><td>{item.rank ? <RankIcon rank={item.rank} /> : "—"}</td><td className="num">{item.might}</td><td className="num">{item.hit}</td><td className="num">{item.crit ?? "—"}</td><td className="num">{item.weight ?? "—"}</td><td>{item.range}</td><td className="num">{item.uses}</td></> : <td className="left">{item.kind}</td>}
        {runRead && <RunWhoCell who={carried.get(item.name)?.map((c) => c.unit)} title={carried.has(item.name) ? carriersText(carried.get(item.name)!) : undefined} />}
        <td className="chevron"><RowCaret open={expanded} /></td>
      </tr>
      {expanded && <tr className="expand-row"><td colSpan={(weapons ? 11 : 3) + Number(runRead)}><span className="expand-label">Details</span><span><LinkedDescription text={item.effect || item.description || item.kind} /></span>
        {carried.has(item.name) && <div className="archive-run-line"><span className="expand-label">This run</span><span>{carried.get(item.name)!.map((c, i) => { const uses = carrierUses(c); return <Fragment key={c.unit.key}>{i > 0 && ", "}<UnitLink unitKey={c.unit.key} name={c.unit.name} />{uses && <span className="muted"> ({uses})</span>}</Fragment>; })}</span></div>}
        {weapons && <div className="archive-run-line"><button type="button" className="btn small" disabled={comparing.blocked(item.name)} title={compareLabel(comparing, item.name, item.name, "weapons")} onClick={() => comparing.open(item.name)}><Icon name={CONCEPT_ICON.compare} /> Compare</button></div>}
      </td></tr>}
    </Fragment>; })}</tbody></table>{rows.length === 0 && <NoMatches what={weapons ? "weapons" : "items"} onReset={() => { setFilter(""); clearFilters(); }} />}</div>
    {weapons && nav.route.id === COMPARE_QUERY && <CompareWeaponsWindow comparing={comparing} weapons={allWeapons} units={units} />}
  </>;
}
