/**
 * Pieces every Supports view uses: who can be supported (Person), the rank badges and timelines, the
 * note chips for route and DLC locks, and the page's filter menu. Styling lives in ../supports.css.
 */
import "./progress.css";
import { CONCEPT_ICON } from "../../../icons/concepts";
import type { Unit } from "../../../api";
import { characterPortraitKey, deadCharacterKeys, runCharacterKeys } from "../../../portraits";
import { AFFILIATIONS, PeopleFilters, passes, routesOf } from "../../../filters";
import { RouteId, SupportPair, SupportRank, pairRoutes } from "../../../reference/supports";
import { attackPair } from "../../../reference/supportRules";
import { progressText, type PairProgress } from "../../../reference/supportProgress";

// The pure rules each view shares live in reference/supportRules.ts (tested on their own).
export { attackPair, isByleth, pairCharKey, pairsByPartner, sameBase, shortNote } from "../../../reference/supportRules";
import { Switch } from "../../ui";
import type { ReactNode } from "react";
import { FilterChip, FilterMenu, Segmented } from "../../common";
import { useSpoiler, spoilerShown } from "../../../spoilers";
import { PeopleFilterChips, PeopleFilterFields, usePeopleFilterCount } from "../../PeopleFilters";
import { Icon } from "../../Icon";
import { FilterLabel } from "../../FilterLabel";

export const HOUSES: readonly string[] = AFFILIATIONS;

/** Support partners who aren't playable units. */
export const NPC_HOUSE: Record<string, string> = { Rhea: "Church of Seiros", Sothis: "Other" };

/** One support participant: a playable unit (Byleth split into M / F) or Rhea / Sothis. */
export interface Person {
  name: string;
  label: string; // shown
  key: string; // portrait key
  house: string;
  charKey: string | null; // Characters page key
}

/** This page's own options; affiliation, current run and route are the shared people filters. */
export interface Filters {
  byleth: "M" | "F";
  endingsOnly: boolean;
}

/** Which Byleth the run has, as the support data splits them. */
export const runBylethGender = (units: Unit[]): "M" | "F" => (characterPortraitKey("byleth", units) === "byleth_f" ? "F" : "M");
export const visibleRanks = (pair: SupportPair): SupportRank[] => spoilerShown("supports") ? pair.ranks : pair.ranks.filter((rank) => rank !== "S" && rank !== "A+");
export const visibleMaxRank = (pair: SupportPair): SupportRank => visibleRanks(pair).at(-1) ?? "C";
export const rankClass = (r: SupportRank) => r.replace("+", "p").toLowerCase();

/** Key used for route availability and affiliation (Characters page key, or the NPC's name). */
export const personKey = (p: Person) => p.charKey ?? p.label.toLowerCase();

export function inRun(p: Person, units: Unit[]): boolean {
  return runCharacterKeys(units).has(personKey(p));
}

export function passesPeople(f: PeopleFilters, p: Person, units: Unit[]): boolean {
  return passes(f, { key: personKey(p), house: p.house, inRun: inRun(p, units), dead: deadCharacterKeys(units).has(personKey(p)) });
}

/** Route lock check for a pair: the pair itself must be possible there, and both people on that route. */
export function pairOnRoutes(p: SupportPair, a: Person, b: Person, routes: RouteId[]): boolean {
  if (!routes.length) return true;
  const own = pairRoutes(p);
  return routes.some(
    (r) => (!own || own.includes(r)) && routesOf(personKey(a)).includes(r) && routesOf(personKey(b)).includes(r),
  );
}

/* ------------------------------------------------------------------ Rank marks */

/** The highest rank a pair reaches: the number worth seeing first. */
export function RankBadge({ rank }: { rank: SupportRank }) {
  const [shown] = useSpoiler("supports");
  if (!shown && (rank === "S" || rank === "A+")) rank = "A";
  return (
    <span className={`sup-badge r-${rankClass(rank)}`} title={`Highest rank: ${rank}`}>
      {rank}
    </span>
  );
}

/** Each rank with when it unlocks: the pair's whole story in one list. */
export function RankTimeline({ p }: { p: SupportPair }) {
  const [shown] = useSpoiler("supports");
  return (
    <ol className="sup-timeline">
      {visibleRanks(p).map((r) => (
        <li key={r}>
          <span className={`sup-rank r-${rankClass(r)}`}>{r}</span>
          <span className="sup-when"><Concealed>{p.avail[r] || "Any Time"}</Concealed>{shown && p.avail[r] && <WikiCredit />}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Support spoiler text, or a quiet "Hidden" in its place. The one switch in the toolbar (SpoilerSwitch)
 * reveals every one of them at once, so rows carry no buttons of their own.
 */
export function Concealed({ children }: { children: ReactNode }) {
  const [shown] = useSpoiler("supports");
  return shown ? <>{children}</> : <span className="sup-concealed" title="Turn on Spoilers in the toolbar to see this">Hidden</span>;
}

/** The page's single spoiler control: support conditions, chapter locks and paired endings. */
export function SpoilerSwitch() {
  const [shown, setShown] = useSpoiler("supports");
  return (
    <span className="filter-label sup-spoiler-switch">
      <Icon name={shown ? CONCEPT_ICON.show : CONCEPT_ICON.hide} />
      <Switch checked={shown} onChange={setShown} label="Spoilers" title="Show support conditions, chapter locks and paired endings" />
    </span>
  );
}

export function WikiCredit() {
  return <div className="muted small"><a href="https://fireemblemwiki.org/wiki/List_of_supports_in_Fire_Emblem:_Three_Houses" target="_blank" rel="noreferrer">Fire Emblem Wiki</a></div>;
}

export function NoteChip({ note }: { note: { text: string; title: string; kind: string } }) {
  const [shown] = useSpoiler("supports");
  if (!shown) return <span className="sup-note-chip">Condition hidden</span>;
  return (
    <span className={`sup-note-chip ${note.kind}`} title={note.title}>
      {note.text}
    </span>
  );
}

/** Paired ending and Linked Attack marks, in that order. */
export function PairMarks({ pair, a, b }: { pair: SupportPair; a: string; b: string }) {
  const [shown] = useSpoiler("supports");
  const ending = shown && (pair.ranks.includes("S") || pair.ranks.includes("A+"));
  return (
    <>
      {ending && (
        <span
          className="ending"
          title={pair.ranks.includes("S") ? "S support: Byleth's paired ending" : "A+ support: paired ending"}
        >
          <Icon name={CONCEPT_ICON.ending} weight="fill" />
        </span>
      )}
      {attackPair(a, b) && (
        <span className="atk" title="Linked Attacks between these two also add Attack">
          <Icon name={CONCEPT_ICON.linked} />
        </span>
      )}
    </>
  );
}


/** What the marks under a list or the matrix mean. */
export function Legend({ ranks, planned, ready }: { ranks?: boolean; /** Explain the matrix's waiting-conversation frame. */ ready?: boolean; /** Explain the planned-pair mark: "dot" on the matrix, "chip" on By Character's rows. */ planned?: "dot" | "chip" }) {
  const [shown] = useSpoiler("supports");
  return (
    <p className="sup-legend">
      {ranks && shown && (
        <>
          <span className="sup-key">
            <span className="sup-rank r-s">S</span> Byleth&rsquo;s ending
          </span>
          <span className="sup-key">
            <span className="sup-rank r-ap">A+</span> paired ending
          </span>
        </>
      )}
      {shown && <span className="sup-key"><span className="ending"><Icon name={CONCEPT_ICON.ending} weight="fill" /></span> paired ending</span>}
      <span className="sup-key">
        <span className="atk">
          <Icon name={CONCEPT_ICON.linked} />
        </span>
        Linked Attack adds Attack
      </span>
      <span className="sup-key">
        <span className="in-run">
          <Icon name={CONCEPT_ICON.inRun} weight="fill" />
        </span>
        in your run
      </span>
      {ready && <span className="sup-key"><span className="sup-ready-frame" aria-hidden="true" /> conversation waiting</span>}
      {planned && (
        <span className="sup-key">
          {planned === "dot" ? <span className="sup-planned-dot" aria-hidden="true" /> : <span className="sup-planned"><Icon name={CONCEPT_ICON.target} /></span>}
          planned
        </span>
      )}
    </p>
  );
}

/** Where the run's pair stands: the rank it has and the points to the next, or the conversation that is waiting. */
export function ProgressChip({ progress }: { progress: PairProgress | null }) {
  if (!progress || (!progress.points && !progress.ready)) return null;
  const text = progressText(progress);
  if (progress.ready) return <span className="sup-ready" title={text}><Icon name={CONCEPT_ICON.supports} /> {progress.ready} ready</span>;
  return (
    <span className="sup-progress" title={text}>
      {progress.rank && <b>{progress.rank}</b>}
      <span>{progress.next ? `${progress.points}/${progress.next.at}` : "Done"}</span>
    </span>
  );
}

/** The same in full, with a bar, for a pair's card and its opened row. */
export function ProgressLine({ progress }: { progress: PairProgress | null }) {
  if (!progress) return null;
  const { points, next, ready } = progress;
  return (
    <div className={`sup-progress-line${ready ? " ready" : ""}`}>
      <span>In your run: {progressText(progress)}</span>
      {next && <span className="sup-progress-bar" aria-hidden="true"><i style={{ width: `${(100 * points) / next.at}%` }} /></span>}
    </div>
  );
}

/* ------------------------------------------------------------------ Filters */

/** A filter to only some pairs: whether it is on, and whether there are any such pairs here. */
interface OnlySwitch {
  on: boolean;
  any: boolean;
  set: (on: boolean) => void;
}

export function FilterControls({
  filters,
  setFilters,
  planned,
  ready,
}: {
  filters: Filters;
  setFilters: (f: Filters) => void;
  /** By Character's planned partners: whether only they show, and whether this character has any. */
  planned?: OnlySwitch;
  /** Pairs with a support conversation waiting in the run; left out when its points were never read. */
  ready?: OnlySwitch;
}) {
  const [shown] = useSpoiler("supports");
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const [peopleCount, clearPeople] = usePeopleFilterCount();
  const active = peopleCount + Number(shown && filters.endingsOnly) + Number(!!planned?.on) + Number(!!ready?.on);
  return (
    <FilterMenu
      count={active}
      onClear={() => {
        const was = filters;
        const restorePeople = clearPeople();
        const wasPlanned = planned?.on;
        const wasReady = ready?.on;
        setFilters({ ...filters, endingsOnly: false });
        if (wasPlanned) planned!.set(false);
        if (wasReady) ready!.set(false);
        return () => {
          if (wasPlanned) planned!.set(true);
          if (wasReady) ready!.set(true);
          restorePeople();
          setFilters(was);
        };
      }}
      chips={
        <>
          {shown && filters.endingsOnly && (
            <FilterChip onClear={() => set({ endingsOnly: false })}><FilterLabel icon={CONCEPT_ICON.ending}>Paired Endings</FilterLabel></FilterChip>
          )}
          {planned?.on && <FilterChip onClear={() => planned.set(false)}><FilterLabel icon={CONCEPT_ICON.target}>Planned</FilterLabel></FilterChip>}
          {ready?.on && <FilterChip onClear={() => ready.set(false)}><FilterLabel icon={CONCEPT_ICON.supports}>Ready</FilterLabel></FilterChip>}
          <PeopleFilterChips />
        </>
      }
    >
      <div className="field">
        <span>Byleth</span>
        <Segmented
          size="mini"
          label="Byleth"
          value={filters.byleth}
          onChange={(byleth) => set({ byleth })}
          options={[
            ["M", <FilterLabel key="male" icon={CONCEPT_ICON.male}>Male</FilterLabel>],
            ["F", <FilterLabel key="female" icon={CONCEPT_ICON.female}>Female</FilterLabel>],
          ]}
        />
      </div>
      <span className="filter-label"><Icon name={CONCEPT_ICON.ending} /><Switch checked={shown && filters.endingsOnly} disabled={!shown} title={shown ? undefined : "Turn on Spoilers to filter by paired endings"} onChange={(endingsOnly) => set({ endingsOnly })} label="Paired endings only" /></span>
      {planned && <span className="filter-label"><Icon name={CONCEPT_ICON.target} /><Switch checked={planned.on} disabled={!planned.any} title={planned.any ? undefined : "No unit plan aims for a support here"} onChange={planned.set} label="Planned partners only" /></span>}
      {ready && <span className="filter-label"><Icon name={CONCEPT_ICON.supports} /><Switch checked={ready.on} disabled={!ready.any} title={ready.any ? undefined : "No support conversation is waiting here"} onChange={ready.set} label="Ready conversations only" /></span>}
      <PeopleFilterFields />
    </FilterMenu>
  );
}
