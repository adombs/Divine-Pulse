import { CONCEPT_ICON } from "../../icons/concepts";
import { gameLanguageLocale } from "../../gameLanguage";
import { Fragment, useMemo, useState } from "react";
import { Icon, IconButton } from "../Icon";
import { useSpoiler } from "../../spoilers";
import { isStoryClass } from "../../reference/links";
import type { Unit } from "../../api";
import { characterPortraitKey, deadCharacterKeys, runCharacterKeys, unitForCharacter } from "../../portraits";
import { onRoster } from "../../roster";
import { crestLabel, crestName } from "../../reference/crests";
import { canonical, searchMatches } from "../../fuzzy";
import { readKeptName, readKeptOne, useKept } from "../../keptChoices";
import {
  Character,
  GameClass,
  ReferenceData,
  SKILL_LABEL,
  SkillKey,
  STAT_KEYS,
  STAT_LABEL,
  StatKey,
  heightOf,
} from "../../reference/types";
import { KeyPortrait } from "../ui";
import { AffiliationIcon } from "../AffiliationIcon";
import { SkillIcon } from "../SkillIcon";
import { SkillChips } from "./SkillChips";
import { ClassGrowthFilter } from "./ClassGrowthFilter";
import { TierIcon } from "./TierIcon";
import { DetailCard, MasterDetail, Section } from "../layout";
import { CharacterHero } from "../character/CharacterHero";
import { characterSprite, SpriteFace } from "../character/CharacterFace";
import { useNav } from "../../nav";
import { AFFILIATIONS, passes, usePeopleFilters } from "../../filters";
import { PeopleFilterChips, PeopleFilterFields, usePeopleFilterCount } from "../PeopleFilters";
import { AbilityLink, ArtLink, ClassLink, CrestLink, SupportsLink, SpellLink, LinkedDescription } from "../Links";
import { spellSummary } from "../../reference/gameData";
import { AbilityIcon, ArtIcon, CrestMark, SpellIcon } from "../../reference/icons";
import "./classes.css";
import "./characters.css";
import "../character/panels.css";
import { RankIcon } from "../RankIcon";
import { nextLearned, unitLearned, type NextLearned } from "../../archiveRun";
import { tidyAbility } from "../../appearance";
import {
  FilterChip,
  FilterMenu,
  RefLink,
  NoMatches,
  SearchBox,
  Segmented,
  Spoiler,
  useSort,
} from "../common";
const compareValues = (a: number | string, b: number | string) => typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), gameLanguageLocale());

type View = "growths" | "bases" | "maxes";
type SortKey = "name" | "house" | StatKey | "total";

const VIEW_LABEL: Record<View, string> = { growths: "Growth Rates", bases: "Base Stats", maxes: "Max Stats" };

// The Values view last chosen, kept between visits.
const VIEW_KEY = "divine-pulse-characters-view";

function readView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return saved !== null && Object.hasOwn(VIEW_LABEL, saved) ? (saved as View) : "growths";
  } catch {
    return "growths";
  }
}

interface Props {
  units: Unit[];
  part2: boolean;
}

/** The Archive's Characters tab: every character's growths, bases and maxes, with the picked one's reference card. */
export function CharacterTable({ data, units, part2 }: { data: ReferenceData } & Props) {
  const nav = useNav();
  const [people] = usePeopleFilters();
  const [showIdentities] = useSpoiler("identities");
  const [showStoryClasses] = useSpoiler("storyClasses");
  const [peopleCount, clearPeople] = usePeopleFilterCount(["affiliation", "run", "status"]);
  const [view, setViewState] = useState<View>(readView);
  const setView = (next: View) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage unavailable: the choice lasts until the page is left.
    }
  };
  const [filter, setFilter] = useState("");
  // Kept between visits; a class since hidden by the spoiler setting, or gone, shows as none.
  const [withClass, setWithClass] = useKept("divine-pulse-characters-with-class", readKeptName);
  const selected = nav.route.id ?? null;
  const select = (key: string) => nav.go({ page: "archive", tab: "characters", id: key });
  const { sort, header } = useSort<SortKey>({ key: "house", dir: 1 }, ["name", "house"], { key: "divine-pulse-characters-sort", columns: ["name", "house", ...STAT_KEYS, "total"] });

  const availableClasses = data.classes.filter((c) => showStoryClasses || !isStoryClass(c.name));
  const shownClass = availableClasses.find((c) => c.name === withClass);
  const cls = view === "growths" ? shownClass : undefined;
  const inRun = useMemo(() => runCharacterKeys(units), [units]);
  const dead = useMemo(() => deadCharacterKeys(units), [units]);
  const value = (c: Character, k: StatKey) => c[view][k] + (cls ? cls.growths[k] : 0);
  const total = (c: Character) => STAT_KEYS.reduce((n, k) => n + value(c, k), 0);

  const rows = useMemo(() => {
    const list = data.characters.filter(
      (c) =>
        passes({ ...people, routes: [] }, { key: c.key, house: c.house, inRun: inRun.has(c.key), dead: dead.has(c.key) }) &&
        searchMatches(filter, c.name, c.full_name, c.house, c.start_class === "Death Knight" && !showIdentities ? "" : c.start_class, ...c.crests.map((x) => x.name), ...c.personal.map((p) => p.name)),
    );
    const houseIdx = (c: Character) => AFFILIATIONS.indexOf(c.house as (typeof AFFILIATIONS)[number]);
    const val = (c: Character): number | string =>
      sort.key === "name" ? c.name : sort.key === "house" ? houseIdx(c) : sort.key === "total" ? total(c) : value(c, sort.key);
    const order = new Map(data.characters.map((c, i) => [c.key, i]));
    return list.sort((a, b) => compareValues(val(a), val(b)) * sort.dir || order.get(a.key)! - order.get(b.key)!);
  }, [data, people, inRun, dead, filter, sort, view, withClass, showIdentities]);

  // The id comes from the URL (the character whose card shows): accept a misspelt or differently cased name too. With
  // none picked, the first row's card shows.
  const current =
    data.characters.find((c) => c.key === selected) ??
    (selected ? data.characters.find((c) => c.name === canonical(selected, data.characters.map((x) => x.name))) : undefined) ??
    rows[0] ??
    null;

  return (
    <MasterDetail
      wide
      detail={
        current && <CharacterCard c={current} data={data} unit={unitForCharacter(current.key, units)} part2={part2} withClass={cls} />
      }
    >
      <div className="toolbar">
        <SearchBox placeholder="Search name, crest, ability" value={filter} onChange={setFilter} />
        <FilterMenu
          count={peopleCount + Number(!!shownClass)}
          onClear={() => {
            const was = withClass;
            const restorePeople = clearPeople();
            setWithClass("");
            return () => {
              restorePeople();
              setWithClass(was);
            };
          }}
          chips={
            <>
              {cls && <FilterChip onClear={() => setWithClass("")}><span className="filter-label"><TierIcon tier={cls.tier} size={18} decorative />Growths as {cls.name}</span></FilterChip>}
              <PeopleFilterChips fields={["affiliation", "run", "status"]} />
            </>
          }
        >
          <PeopleFilterFields fields={["affiliation", "run", "status"]} />
          <ClassGrowthFilter classes={availableClasses} value={shownClass ? withClass : ""} onChange={setWithClass} />
        </FilterMenu>
        <span className="toolbar-end">
          <Segmented label="Values" value={view} onChange={setView} options={(Object.keys(VIEW_LABEL) as View[]).map((v) => [v, VIEW_LABEL[v]] as const)} />
        </span>
      </div>
      <div className="table-wrap">
        <table className="units ref-table">
          <thead>
            <tr>
              {header("name", "Name", { className: "left" })}
              {header("house", <Icon name={CONCEPT_ICON.affiliation} />, { className: "left house-col", title: "Sort by house" })}
              {STAT_KEYS.map((k) => header(k, STAT_LABEL[k], { stat: k }))}
              {header("total", "Total", { className: "bst-col", title: `Sum of the nine ${VIEW_LABEL[view].toLowerCase()}` })}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr
                key={c.key}
                className={current?.key === c.key ? "selected" : ""}
                onClick={() => select(c.key)}
                tabIndex={0}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select(c.key))}
              >
                <td className="left name-cell">
                  <div className="who">
                    <KeyPortrait portraitKey={characterPortraitKey(c.key, units)} name={c.name} part2={part2} size={34} />
                    <div className="who-text">
                      <span className="who-name">
                        {c.name}
                        {inRun.has(c.key) && (dead.has(c.key) ? (
                          <span className="in-run fallen" title="Died in your active run">
                            <Icon name={CONCEPT_ICON.dead} />
                          </span>
                        ) : (
                          <span className="in-run" title="In your active run">
                            <Icon name={CONCEPT_ICON.inRun} weight="fill" />
                          </span>
                        ))}
                      </span>
                      <span className="who-class">{c.start_class === "Death Knight" && !showIdentities ? "Class hidden" : c.start_class}</span>
                    </div>
                  </div>
                </td>
                <td className="left house-cell">
                  <AffiliationIcon house={c.house} />
                </td>
                {STAT_KEYS.map((k) => (
                  <td key={k} className="num" title={cls ? `${c.growths[k]} + ${cls.growths[k]} (${cls.name})` : undefined}>
                    {value(c, k)}
                  </td>
                ))}
                <td className="num bst-col">{total(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <NoMatches
            what="characters"
            onReset={() => {
              setFilter("");
              clearPeople();
            }}
          />
        )}
      </div>
    </MasterDetail>
  );
}

function CharacterCard({
  c,
  data,
  unit,
  part2,
  withClass,
}: {
  c: Character;
  data: ReferenceData;
  unit?: Unit;
  part2: boolean;
  withClass?: GameClass;
}) {
  const nav = useNav();
  // Byleth starts as the tracked Byleth's portrait (see the Portrait setting on their roster card), until one is
  // picked here; the pick is kept between visits, as the Supports page keeps its Byleth.
  const [bylethGenderChoice, setBylethGender] = useKept<"m" | "f" | null>("divine-pulse-characters-byleth", (raw) => readKeptOne<"m" | "f" | null>(raw, ["m", "f"], null));
  const bylethGender = bylethGenderChoice ?? (unit && characterPortraitKey("byleth", [unit]) === "byleth_f" ? "f" : "m");
  const isByleth = c.key === "byleth";
  const portraitKeyName = isByleth ? `byleth_${bylethGender}` : c.key;
  const classNames = new Set(data.classes.map((x) => x.name));
  const classLink = (name: string) => (name && classNames.has(name) ? <ClassLink name={name} /> : name || "—");
  const art = (name: string) => data.combat_arts.find((a) => a.name === name);
  const learnedAbilities = c.abilities.filter((a) => !/^Battalion /.test(a.name));
  // In the loaded run, as the game was last read: what the unit has learned, marked, and what it learns next.
  const runUnit = unit && unit.learned_arts !== undefined && !unit.death && onRoster(unit) ? unit : undefined;
  const has = useMemo(() => runUnit && {
    art: unitLearned(runUnit, "art"),
    ability: unitLearned(runUnit, "ability", tidyAbility),
    spell: unitLearned(runUnit, "spell"),
  }, [runUnit]);
  const learnedMark = (learned: boolean | undefined) =>
    learned && runUnit ? <span className="learned-mark" title={`${runUnit.name} has it`}><span aria-hidden>✓</span><span className="sr-only">Learned</span></span> : null;
  // The one each list brings next is framed, with the unit's rank now.
  const next = has && runUnit ? {
    ability: nextLearned(learnedAbilities, has.ability, runUnit.skills, tidyAbility),
    art: nextLearned(c.arts, has.art, runUnit.skills),
    reason: nextLearned(c.spells.reason, has.spell, runUnit.skills, undefined, "reason"),
    faith: nextLearned(c.spells.faith, has.spell, runUnit.skills, undefined, "faith"),
  } : undefined;
  const isNext = (n: NextLearned | null | undefined, entry: { name: string; rank: string }) => !!n && n.name === entry.name && n.rank === entry.rank;
  const nextMark = (n: NextLearned) => <span className="next-mark" title={`Next for ${runUnit!.name}: ${n.name} at ${SKILL_LABEL[n.skill]} ${n.rank}`}>now {n.now ?? "—"}</span>;
  const battalionAbilities = c.abilities.filter((a) => /^Battalion /.test(a.name));
  const crestText = (list: { name: string; major: boolean }[]) =>
    list.length ? list.map((x) => crestLabel(x.name, x.major)).join(", ") : "None";
  const crestList = (list: { name: string; major: boolean }[]) =>
    list.length ? list.map((x) => <span key={`${x.name}-${x.major}`}><CrestLink name={x.name}>{crestLabel(x.name, x.major)}</CrestLink> <CrestMark name={x.name} major={x.major} /></span>) : <span className="muted">None</span>;
  // A learned ability or art's skill (its icon) and rank.
  const rankMark = (a: { skill?: SkillKey | ""; rank: string }) => (
    <>
      {a.skill && <SkillIcon skill={a.skill} />} <RankIcon rank={a.rank} />
    </>
  );
  const hiddenCrests = c.crests_spoiler && crestText(c.crests_spoiler) !== crestText(c.crests) ? crestText(c.crests_spoiler) : null;

  return (
    <DetailCard
      title={c.name}
      scope="reference"
      icon={<AffiliationIcon house={c.house} />}
      label={`${c.name} reference`}
      // General only: what the run's unit has is on the Roster, one click away.
      actions={unit && onRoster(unit) && <IconButton icon={CONCEPT_ICON.roster} label={`Open ${unit.name} on the Roster`} onClick={() => nav.go({ page: "roster", id: unit.key })} />}
    >
      <CharacterHero
        key={c.key}
        name={c.name}
        layout="flip"
        scope="reference"
        face={
          <span className="cv-face"><KeyPortrait portraitKey={portraitKeyName} name={c.name} part2={part2} size={96} /></span>
        }
        backFace={
          <SpriteFace
            sprite={characterSprite(portraitKeyName, c.start_class, isByleth ? bylethGender === "f" : c.gender === "Female")}
            name={c.name}
          />
        }
        facts={[
          ["Name", <span key="name" title={c.full_name}>{c.full_name}</span>],
          ["Class", c.start_class === "Death Knight" ? <Spoiler key="class" category="identities">{classLink(c.start_class)}</Spoiler> : classLink(c.start_class)],
          ["Crest", <span key="crest" className="crest-marks">{crestList(c.crests)}{!isByleth && hiddenCrests && <Spoiler>{crestList(c.crests_spoiler!)}</Spoiler>}</span>],
        ]}
        backFacts={[
          ["Gender", isByleth ? (
            <span key="gender" className="gender-toggle" role="group" aria-label="Byleth's gender">
              {(["m", "f"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  className={bylethGender === g ? "on" : ""}
                  aria-pressed={bylethGender === g}
                  aria-label={g === "m" ? "Male" : "Female"}
                  title={g === "m" ? "Male" : "Female"}
                  onClick={() => setBylethGender(g)}
                >
                  <Icon name={g === "m" ? CONCEPT_ICON.male : CONCEPT_ICON.female} />
                </button>
              ))}
            </span>
          ) : c.gender],
          ["Affiliation", c.house || "—"],
          ["Birthday", unit?.birthday || c.birthday || "—"],
          ["Height", heightOf(c, isByleth ? bylethGender === "f" : undefined) || "—"],
        ]}
      />

      <Section title="Stats" icon={CONCEPT_ICON.growth}>
        <div className="archive-stat-panel">
        <SkillChips character={c} />
        <div className="stats-split character-stats">
        <table className="ref-stats">
          <thead>
            <tr>
              <th scope="col" className="left">Stat</th>
              <th scope="col" title="Stats when the character joins">Base</th>
              <th scope="col" title="Chance (%) to gain a point each level">Growth</th>
              {withClass && <th scope="col" title={`Growth as a ${withClass.name}`}>+{withClass.name.split(" ")[0]}</th>}
              <th scope="col" title="Highest the stat can go">Max</th>
            </tr>
          </thead>
          <tbody>
            {STAT_KEYS.map((k) => (
              <tr key={k}>
                <th scope="row">{STAT_LABEL[k]}</th>
                <td>{c.bases[k]}</td>
                <td>
                  <span className="growth">
                    <span className="stat-bar" aria-hidden>
                      <span style={{ width: `${Math.min(100, c.growths[k])}%` }} />
                    </span>
                    <span>{c.growths[k]}%</span>
                  </span>
                </td>
                {withClass && <td>{c.growths[k] + withClass.growths[k]}%</td>}
                <td>{c.maxes[k]}</td>
              </tr>
            ))}
            <tr className="total">
              <th scope="row">Total</th>
              <td>{STAT_KEYS.reduce((n, k) => n + c.bases[k], 0)}</td>
              <td>{STAT_KEYS.reduce((n, k) => n + c.growths[k], 0)}%</td>
              {withClass && <td>{STAT_KEYS.reduce((n, k) => n + c.growths[k] + withClass.growths[k], 0)}%</td>}
              <td>{STAT_KEYS.reduce((n, k) => n + c.maxes[k], 0)}</td>
            </tr>
          </tbody>
        </table>
        </div>
        </div>
      </Section>

      <Section title="Abilities" icon={CONCEPT_ICON.ability}>
        <ul className="item-list">
          {c.personal.map((p) => (
            <li key={p.name} className="personal" title="Personal ability">
              <span>
                <AbilityIcon name={p.name} />
                <b>
                  <AbilityLink name={p.name} />
                </b>
                <span className="desc"><LinkedDescription text={p.description} /></span>
              </span>
            </li>
          ))}
          {c.budding && !art(c.budding.unlock) && (
            <li className="personal" title={`Budding talent: unlocked by training ${SKILL_LABEL[c.budding.skill]}`}>
              <span>
                <SkillIcon skill={c.budding.skill} aptitude="budding" title={`Budding talent in ${SKILL_LABEL[c.budding.skill]}`} /> →{" "}
                <b><AbilityLink name={c.budding.unlock} /></b>
                <span className="desc"><LinkedDescription text={c.budding.description} /></span>
              </span>
            </li>
          )}
        </ul>
        {learnedAbilities.length > 0 && (
          <>
            <h4 className="sub-title">Skill abilities</h4>
            <ul className="item-list learned" title="From skill ranks">
              {learnedAbilities.map((a) => (
                <li key={`a-${a.name}-${a.rank}`} className={isNext(next?.ability, a) ? "next-learned" : undefined} title={data.abilities.find((x) => x.name === a.name)?.description}>
                  <span>
                    <AbilityIcon name={a.name} />
                    <AbilityLink name={a.name} />
                  </span>
                  <span className="rank">{learnedMark(has?.ability.has(tidyAbility(a.name)))}{isNext(next?.ability, a) && nextMark(next!.ability!)}{rankMark(a)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {battalionAbilities.length > 0 && (
          <>
            <h4 className="sub-title">Battalion abilities</h4>
            <ul className="item-list learned" title="Available while the battalion has endurance">
              {battalionAbilities.map((a) => (
                <li key={`b-${a.name}-${a.rank}`} title={data.abilities.find((x) => x.name === a.name)?.description}>
                  <span>
                    <AbilityIcon name={a.name} />
                    <AbilityLink name={a.name} />
                  </span>
                  <span className="rank">{rankMark(a)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title="Combat Arts" icon={CONCEPT_ICON.art}>
        {c.budding && art(c.budding.unlock) && (
          <ul className="item-list">
            <li className="personal" title={`Budding talent in ${SKILL_LABEL[c.budding.skill]}`}>
              <span><ArtIcon name={c.budding.unlock} /><ArtLink name={c.budding.unlock} />
                <span className="desc"><LinkedDescription text={c.budding.description} /></span>
              </span>
            </li>
          </ul>
        )}
        <h4 className="sub-title">Learned from skill ranks</h4>
        {c.arts.length > 0 ? (
          <>
            <ul className="item-list learned" title="Learned from skill ranks">
              {c.arts.map((a) => {
                const info = art(a.name);
                return (
                  <li key={`c-${a.name}-${a.rank}-${a.skill}`} className={isNext(next?.art, a) ? "next-learned" : undefined} title={info ? artSummary(info) : undefined}>
                    <span>
                      <ArtIcon name={a.name} />
                      <ArtLink name={a.name} />
                    </span>
                    <span className="rank">{learnedMark(has?.art.has(a.name))}{isNext(next?.art, a) && nextMark(next!.art!)}{rankMark(a)}</span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : <p className="muted">No learned combat arts</p>}
      </Section>

      <Section title="Spells" icon={CONCEPT_ICON.spell}>
        {(c.spells.reason.length > 0 || c.spells.faith.length > 0) && (
          <div className="spell-cols">
            {(["reason", "faith"] as const).map((school) => (
              <div key={school}>
                <h4 className="sub-title">
                  <SkillIcon skill={school} title={school === "reason" ? "Reason spells" : "Faith spells"} />
                  {next?.[school] && nextMark(next[school]!)}
                </h4>
                <ul className="item-list">
                  {c.spells[school].map((s) => (
                    <li key={s.name} className={isNext(next?.[school], s) ? "next-learned" : undefined} title={spellSummary(data.magic.find((m) => m.name === s.name))}>
                      <span>
                        <SpellIcon name={s.name} />
                        <SpellLink name={s.name} />
                      </span>
                      <span className="rank">{learnedMark(has?.spell.has(s.name))}<RankIcon rank={s.rank} /></span>
                    </li>
                  ))}
                  {c.spells[school].length === 0 && <li className="muted">None</li>}
                </ul>
              </div>
            ))}
          </div>
        )}
        {c.spells.reason.length === 0 && c.spells.faith.length === 0 && <p className="muted">No spells</p>}
      </Section>

      <p className="card-link">
        <SupportsLink name={c.name}>Supports &amp; gifts <Icon name={CONCEPT_ICON.go} /></SupportsLink>
      </p>
    </DetailCard>
  );
}

export function artSummary(a: { might: string; hit: string; crit: string; range: string; cost: string; description: string }): string {
  const parts = [
    a.might && `Mt ${a.might}`,
    a.hit && `Hit ${a.hit}`,
    a.crit && `Crit ${a.crit}`,
    a.range && `Rng ${a.range}`,
    a.cost && `Cost ${a.cost}`,
  ].filter(Boolean);
  return parts.join(" · ") + (a.description ? `\n${a.description}` : "");
}

/** The Archive's Crests tab. */
export function CrestTable({ data, units, part2 }: { data: ReferenceData } & Props) {
  const nav = useNav();
  const [people] = usePeopleFilters();
  const [filter, setFilter] = useState("");
  const [peopleCount, clearPeople] = usePeopleFilterCount(["affiliation", "run", "status"]);
  const runKeys = useMemo(() => runCharacterKeys(units), [units]);
  const deadKeys = useMemo(() => deadCharacterKeys(units), [units]);
  const filtered = data.crests.filter((crest) => {
    const bearers = [...crest.bearers.major, ...crest.bearers.minor].map((name) => data.characters.find((ch) => ch.name === name)).filter((ch): ch is Character => !!ch);
    const matching = bearers.filter((ch) => passes({ ...people, routes: [] }, { key: ch.key, house: ch.house, inRun: runKeys.has(ch.key), dead: deadKeys.has(ch.key) }));
    return (!people.affiliations.length && !people.runOnly && !people.status.length || matching.length > 0) && searchMatches(filter, crest.name, crest.effect, ...matching.map((ch) => ch.name));
  });
  const selected = nav.route.id ?? filtered[0]?.name;
  // A crest opened from a link shows even when a kept filter leaves it out of the list.
  const current = data.crests.find((c) => c.name === selected) ?? filtered[0];
  const select = (name: string) => nav.go({ page: "archive", tab: "crests", id: name });
  if (!filtered.length) return <><div className="toolbar"><SearchBox placeholder="Search crest, effect or bearer" value={filter} onChange={setFilter} /><FilterMenu count={peopleCount} onClear={clearPeople} chips={<PeopleFilterChips fields={["affiliation", "run", "status"]} />}><PeopleFilterFields fields={["affiliation", "run", "status"]} /></FilterMenu></div><NoMatches what="crests" onReset={() => { setFilter(""); clearPeople(); }} /></>;
  const bearerGroup = (title: string, names: string[]) => {
    const people = names.map((n) => data.characters.find((c) => c.name === n)).filter((c): c is Character => !!c);
    if (!people.length) return null;
    return (
      <>
        <h4 className="sub-title">{title}</h4>
        <div className="people unit-grid">
          {people.map((ch) => {
            const person = (
              <RefLink onClick={() => nav.go({ page: "archive", tab: "characters", id: ch.key })} title={`Open ${ch.name} in the Archive`}>
                <span className="person">
                  <KeyPortrait portraitKey={characterPortraitKey(ch.key, units)} name={ch.name} part2={part2} size={72} />
                  <span className="person-name">{ch.name}</span>
                </span>
              </RefLink>
            );
            // Some bearer lists include identities that the character's visible crest list still calls Mystery.
            const publicCrest = ch.crests.some((crest) => crest.name === current.name && crest.major === (title === "Major bearers"));
            return publicCrest ? <Fragment key={ch.key}>{person}</Fragment> : <Spoiler key={ch.key} category="crests">{person}</Spoiler>;
          })}
        </div>
      </>
    );
  };
  const hasBearers = current.bearers.major.length + current.bearers.minor.length > 0;
  return (
    <MasterDetail
      wide
      detail={
        <DetailCard title={crestName(current.name)} icon={<CrestMark name={current.name} />} label={`${crestName(current.name)} crest reference`}>
          <div className="crest-head">
            <div>
              <p><LinkedDescription text={current.effect} /></p>
            </div>
          </div>
          {bearerGroup("Major bearers", current.bearers.major)}
          {bearerGroup("Minor bearers", current.bearers.minor)}
          {!hasBearers && <p className="muted">No playable bearer is known.</p>}
        </DetailCard>
      }
    >
      <div className="toolbar"><SearchBox placeholder="Search crest, effect or bearer" value={filter} onChange={setFilter} /><FilterMenu count={peopleCount} onClear={clearPeople} chips={<PeopleFilterChips fields={["affiliation", "run", "status"]} />}><PeopleFilterFields fields={["affiliation", "run", "status"]} /></FilterMenu><span className="muted small">{filtered.length} crests</span></div>
      <div className="table-wrap crest-table-wrap">
        <table className="units ref-table crest-table">
          <thead>
            <tr>
              <th className="left">Crest</th>
              <th className="left">Effect</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((crest) => (
              <tr
                key={crest.name}
                className={current.name === crest.name ? "selected" : ""}
                onClick={() => select(crest.name)}
                tabIndex={0}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select(crest.name))}
              >
                <td className="left name-cell">
                  <div className="who">
                    <CrestMark name={crest.name} />
                    <span className="who-name">{crestName(crest.name)}</span>
                  </div>
                </td>
                <td className="left wrap small"><LinkedDescription text={crest.effect} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </MasterDetail>
  );
}
