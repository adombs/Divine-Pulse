/** A class's card in the Archive's Classes tab (ClassesPage.tsx): its hero, stats ledger, abilities, lore, and who in the run can take its exam. */
import { CONCEPT_ICON } from "../../icons/concepts";
import { gameLanguageLocale } from "../../gameLanguage";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { Unit } from "../../api";
import { characterPortraitKey, deadCharacterKeys, runCharacterKeys } from "../../portraits";
import { portraitCharacterId } from "../../portraits";
import { SpriteIndex, UnitSprite } from "../battle/mapIcons";
import { CLASS_UNIT } from "../../reference/classSprites";
import { passes, usePeopleFilters } from "../../filters";
import { AbilityLink, ArtLink, LinkedDescription, UnitLink } from "../Links";
import { SkillIcon } from "../SkillIcon";
import { RankIcon } from "../RankIcon";
import { SkillChips } from "./SkillChips";
import { classTakers, lastLevels, type ClassTaker } from "../../classTakers";
import { useRunBattles } from "../../runBattles";
import { characterKeyOfUnit } from "../../portraits";
import { Character, GameClass, ReferenceData, SKILL_LABEL, STAT_KEYS, STAT_LABEL, Tier } from "../../reference/types";
import { AbilityIcon, ArtIcon } from "../../reference/icons";
import { DetailCard, Section } from "../layout";
import { artSummary } from "./CharactersPage";
import { TierIcon, tierMetalStyle } from "./TierIcon";
import { Icon } from "../Icon";
import { useSpoiler } from "../../spoilers";
import { Spoiler } from "../common";
import { fmt, VIEW_HINT } from "./classViews";
import { PeopleRow, WhoFilters } from "./ArchiveTables";

/**
 * How well a character's strengths line up with the class's required skills (higher is better), or null
 * when they don't fit: a weakness in a required skill, or strengths in fewer than half of them.
 */
function fit(ch: Character, c: GameClass): number | null {
  if (c.gender && ch.gender !== c.gender && ch.gender !== "Either") return null;
  if (!c.requirements.length) return null;
  const scores = c.requirements.map((r): number => {
    const a = ch.skills[r.skill].aptitude;
    return a === "strong" ? 2 : a === "budding" || a === "weak_budding" ? 1 : a === "weak" ? -2 : 0;
  });
  if (c.requirement_any) return Math.max(...scores) > 0 ? Math.max(...scores) : null;
  const good = scores.filter((s) => s > 0).length;
  if (scores.some((s) => s < 0) || good < Math.ceil(scores.length / 2)) return null;
  return scores.reduce((n, s) => n + s, 0);
}

/** The four steps of the class-change ladder, in order (DLC classes sit on the Advanced step). */
const LADDER: Tier[] = ["Beginner", "Intermediate", "Advanced", "Master"];

/** The level each step's exam asks for, from the classes on it. */
function ladderGates(classes: GameClass[]): Partial<Record<Tier, number>> {
  const gates: Partial<Record<Tier, number>> = {};
  for (const c of classes) if (c.level && !gates[c.tier]) gates[c.tier] = c.level;
  return gates;
}

/** The biggest growth change any class makes, so every class's growth bars share one scale. */
function growthScale(classes: GameClass[]): number {
  return Math.max(10, ...classes.flatMap((c) => STAT_KEYS.map((k) => Math.abs(c.growths[k] ?? 0))));
}

export function ClassCard({
  c,
  data,
  units,
  part2,
  sprites,
  runId,
  battleVersion,
  actions,
}: {
  c: GameClass;
  data: ReferenceData;
  units: Unit[];
  part2: boolean;
  sprites: SpriteIndex | null;
  runId: string | null;
  battleVersion: number;
  /** Buttons for the card's banner (the Classes tab's Compare). */
  actions?: ReactNode;
}) {
  const [people] = usePeopleFilters();
  const runKeys = runCharacterKeys(units);
  const deadKeys = deadCharacterKeys(units);
  const gates = useMemo(() => ladderGates(data.classes), [data.classes]);
  const scale = useMemo(() => growthScale(data.classes), [data.classes]);
  // The shared people filters (affiliation, current run, route) narrow who is listed here too.
  const shown = (ch: Character) => passes(people, { key: ch.key, house: ch.house, inRun: runKeys.has(ch.key), dead: deadKeys.has(ch.key) });
  const restricted = /only/i.test(c.restriction) && !/certified/i.test(c.restriction);
  const fits = restricted
    ? []
    : data.characters
        .filter(shown)
        .map((ch) => ({ ch, score: fit(ch, c) }))
        .filter((x): x is { ch: Character; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score || a.ch.name.localeCompare(b.ch.name, gameLanguageLocale()));
  const starters = data.characters.filter((ch) => ch.start_class === c.name && shown(ch));
  const restriction = c.name === "Death Knight" ? <Spoiler category="identities">{c.restriction}</Spoiler> : c.restriction;

  return (
    <DetailCard title={c.name} icon={<TierIcon tier={c.tier} size={30} />} label={`${c.name} reference`} actions={actions}>
      {/* display: contents, so the sections stay the card's own panes; it only carries the tier's metal. */}
      <div className="class-detail" style={tierMetalStyle(c.tier)}>
        <ClassHero c={c} data={data} units={units} sprites={sprites} gates={gates} restriction={restriction} />

        <Section title="Stats" icon={CONCEPT_ICON.growth}>
          <ClassLedger c={c} scale={scale} />
        </Section>

        <Section title="Abilities" icon={CONCEPT_ICON.ability}>
          <ClassAbilities c={c} data={data} />
        </Section>

        <Section title="Units" icon={CONCEPT_ICON.roster}>
          <>
            {runId && units.length > 0 && <ClassRunTakers c={c} data={data} units={units} runId={runId} battleVersion={battleVersion} />}
            <WhoFilters />
            {starters.length > 0 && (
              <>
                <h3 className="class-subhead">Starts in this class</h3>
                {c.name === "Death Knight" ? <Spoiler category="identities"><PeopleRow people={starters} part2={part2} /></Spoiler> : <PeopleRow people={starters} part2={part2} />}
              </>
            )}
            {fits.length > 0 ? (
              <>
                <h3 className="class-subhead" title="Strengths (or budding talents) in at least half of the required skills, and no weakness in any of them">
                  Strong in its skills
                </h3>
                <PeopleRow people={fits.map((f) => f.ch)} part2={part2} skills={c.requirements.map((r) => r.skill)} />
              </>
            ) : (
              starters.length === 0 && <p className="muted">{restricted ? "Restricted class." : "Nobody stands out for this class."}</p>
            )}
          </>
        </Section>
      </div>
    </DetailCard>
  );
}

/** The skill rank a unit still needs for the class (any one of them, for a class that takes any). */
function takerNeeds(c: GameClass, t: ClassTaker): string {
  return t.missing.map((m) => `${SKILL_LABEL[m.skill]} ${m.rank}`).join(c.requirement_any ? " or " : ", ");
}

/**
 * The class's card in the Archive, This run: who of the loaded run's living units could take its exam today, who is
 * one step short and what that step is, and who is in it or has mastered it. Levels come from the run's battles: nobody
 * is called ready before they are read, and if they can't be, only the skill ranks are checked and it says so.
 */
function ClassRunTakers({ c, data, units, runId, battleVersion }: { c: GameClass; data: ReferenceData; units: Unit[]; runId: string; battleVersion: number }) {
  const read = useRunBattles(runId, battleVersion);
  const levels = useMemo(() => (read.state === "ready" ? lastLevels(read.battles) : null), [read]);
  const takers = useMemo(() => classTakers(units, c, {
    characterKey: characterKeyOfUnit,
    character: (u) => data.characters.find((ch) => ch.key === characterKeyOfUnit(u)),
    levelOf: (u) => levels?.get(u.key),
  }), [units, c, data.characters, levels]);
  const names = (list: { unit: Unit }[]) => list.map(({ unit }, i) => (
    <Fragment key={unit.key}>{i > 0 && ", "}<UnitLink unitKey={unit.key} name={unit.name} /></Fragment>
  ));
  // One line for each step that is missing, with everyone who is missing it.
  const steps = new Map<string, ClassTaker[]>();
  for (const t of takers.short) {
    const step = t.levelShort ? `Level ${c.level}` : takerNeeds(c, t);
    steps.set(step, [...(steps.get(step) ?? []), t]);
  }
  const inClass = takers.has.filter((h) => !h.mastered);
  const mastered = takers.has.filter((h) => h.mastered);
  const none = !takers.ready.length && !takers.short.length && !takers.has.length;
  // Dancer, Noble, Commoner: no exam to be ready for.
  if (none && !c.level && !c.requirements.length) return null;
  return (
    <div className="class-run">
      <h3 className="class-subhead">This run</h3>
      {read.state === "loading" ? (
        <p className="muted small" role="status">Reading the run's battles…</p>
      ) : none ? (
        <p className="muted small">Nobody in the run is ready or one step away.</p>
      ) : (
        <dl className="class-run-list">
          {takers.ready.length > 0 && <><dt>Ready</dt><dd>{names(takers.ready)}</dd></>}
          {takers.short.length > 0 && (
            <>
              <dt>One step short</dt>
              <dd>
                <ul className="class-run-short">
                  {[...steps].map(([step, list]) => (
                    <li key={step}>
                      <b>{step}</b>{" "}
                      {list.map((t, i) => (
                        <Fragment key={t.unit.key}>
                          {i > 0 && ", "}<UnitLink unitKey={t.unit.key} name={t.unit.name} />{t.levelShort && <span className="muted"> (now {t.level})</span>}
                        </Fragment>
                      ))}
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          {inClass.length > 0 && <><dt>In this class</dt><dd>{names(inClass)}</dd></>}
          {mastered.length > 0 && <><dt>Mastered</dt><dd>{names(mastered)}</dd></>}
        </dl>
      )}
      {read.state === "error" && <p className="muted small">Levels couldn't be read from the run's battles, so only skill ranks are checked.</p>}
    </div>
  );
}

/**
 * A class's description. A compact card clamps it to two lines (classes.css); "Show all" appears only when the clamp
 * actually hides text, and opens it in place. Keyed by class, so another class starts closed; it also re-measures
 * whenever the text changes, since a new text can overflow the same box without resizing it.
 */
function ClassLore({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text]);
  return (
    <div className={`class-lore-wrap${open ? " open" : ""}`}>
      <p ref={ref} className="class-lore">
        <LinkedDescription text={text} />
      </p>
      {(clamped || open) && (
        <button type="button" className="class-lore-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

/**
 * The top of a class card: its unit on a dais lit in the tier's metal, what the class is, what it takes to get in and
 * how it moves, and where it sits on the class-change ladder.
 */
function ClassHero({
  c,
  data,
  units,
  sprites,
  gates,
  restriction,
}: {
  c: GameClass;
  data: ReferenceData;
  units: Unit[];
  sprites: SpriteIndex | null;
  gates: Partial<Record<Tier, number>>;
  restriction: ReactNode;
}) {
  const step: Tier = c.tier === "DLC" ? "Advanced" : c.tier;
  const onLadder = LADDER.includes(step);
  const here = LADDER.indexOf(step);
  const kicker = c.tier === "DLC" ? "DLC class, Advanced tier" : `${c.tier} class`;
  const weakTo = c.types
    .filter((t) => t !== "Infantry")
    .map((t) => (t === "Armored" ? "armorslayers" : t === "Cavalry" ? "horseslayers" : "bows"));
  const mountMv = c.mount_boosts.mv;

  return (
    <header className="class-hero">
      <div className="class-hero-top">
        <div className="class-dais">
          <ClassSprite c={c} index={sprites} units={units} data={data} size={104} />
        </div>
        <div className="class-hero-body">
          <p className="class-kicker">{kicker}</p>
          {c.description && <ClassLore key={c.name} text={c.description} />}
          <dl className="class-exam">
            <div>
              <dt>Requires</dt>
              <dd>{c.requirements.length ? <Requirements c={c} /> : <span className="class-exam-text">{restriction || "Nothing"}</span>}</dd>
            </div>
            {!!c.level && (
              <div className="class-exam-level">
                <dt>Exam</dt>
                <dd title={c.seal ?? undefined}>
                  <span className="class-exam-big">Lv {c.level}</span>
                </dd>
              </div>
            )}
            <div className="class-exam-moves">
              <dt>Moves</dt>
              <dd title={`${c.types.join(", ") || "Movement"}${mountMv ? `, ${mountMv > 0 ? "+" : ""}${mountMv} while mounted` : ""}`}>
                <span className="class-exam-big">{c.bases.mv}</span>
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {onLadder && (
        <ol className="class-rail" aria-label="Class tiers">
          {LADDER.map((t, i) => (
            <li
              key={t}
              className={i === here ? "here" : i < here ? "past" : ""}
              style={tierMetalStyle(t)}
              aria-current={i === here ? "step" : undefined}
            >
              <TierIcon tier={t} size={32} decorative />
              <span className="rung-name">{t}</span>
              {gates[t] && <span className="rung-gate">Lv {gates[t]}</span>}
            </li>
          ))}
        </ol>
      )}

      {(weakTo.length > 0 || c.gender || c.restriction) && (
        <div className="class-notes">
          {/* Centred on the card under the ladder; the wiki link takes its own line at the right. */}
          {(weakTo.length > 0 || c.gender || (c.requirements.length > 0 && c.restriction)) && (
            <div className="class-note-group">
              {weakTo.map((w) => (
                <span key={w} className="class-note warn">
                  <Icon name={CONCEPT_ICON.warning} />
                  Weak to {w}
                </span>
              ))}
              {c.gender && (
                <span className="class-note">
                  <Icon name={c.gender === "Male" ? CONCEPT_ICON.male : CONCEPT_ICON.female} />
                  {c.gender === "Male" ? "Men" : "Women"} only
                </span>
              )}
              {c.requirements.length > 0 && c.restriction && <span className="class-note plain">{restriction}</span>}
            </div>
          )}
          {c.restriction && (
            <a className="class-wiki" href="https://fireemblemwiki.org/wiki/Class_change" target="_blank" rel="noreferrer">
              Class change on Fire Emblem Wiki
            </a>
          )}
        </div>
      )}
    </header>
  );
}

/** A growth change as a bar from the middle: right and green for a gain, left and red for a loss. */
function GrowthBar({ value, scale }: { value: number; scale: number }) {
  const share = Math.min(50, (Math.abs(value) / scale) * 50);
  const tone = value > 0 ? "up" : value < 0 ? "down" : "flat";
  return (
    <span className={`growth-bar ${tone}`}>
      <span className="growth-track" aria-hidden>
        <span className="growth-fill" style={{ width: `${share}%` }} />
      </span>
      <span className="growth-value">{value ? `${value > 0 ? "+" : ""}${value}%` : "·"}</span>
    </span>
  );
}

function MountMark({ value }: { value: number | undefined }) {
  if (!value) return null;
  return (
    <span className={`ledger-mount${value < 0 ? " neg" : ""}`} title={`${value > 0 ? "+" : ""}${value} more while mounted`}>
      {value > 0 ? `+${value}` : value}
    </span>
  );
}

/** The class's stats as one ledger: the floor it sets, what it adds while worn, and how it bends growth. */
function ClassLedger({ c, scale }: { c: GameClass; scale: number }) {
  const growthTotal = STAT_KEYS.reduce((n, k) => n + (c.growths[k] ?? 0), 0);
  const boostTotal = STAT_KEYS.reduce((n, k) => n + (c.boosts[k] ?? 0), 0);
  const trains = c.proficient.length > 0 || Object.values(c.skill_bonus).some(Boolean);
  const sign = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "flat");
  return (
    <>
      <div className="class-ledger-wrap">
        <table className="class-ledger">
          <thead>
            <tr>
              <th aria-label="Stat" />
              <th title={VIEW_HINT.bases}>Base</th>
              <th title={VIEW_HINT.boosts}>Boost</th>
              <th className="ledger-growth" title={VIEW_HINT.growths}>Growth</th>
            </tr>
          </thead>
          <tbody>
            {STAT_KEYS.map((k) => (
              <tr key={k}>
                <th scope="row">{STAT_LABEL[k]}</th>
                <td className="ledger-base">{c.bases[k]}</td>
                <td className={`ledger-boost ${sign(c.boosts[k])}`}>
                  {fmt(c.boosts[k], "boosts")}
                  <MountMark value={c.mount_boosts[k]} />
                </td>
                <td className="ledger-growth">
                  <GrowthBar value={c.growths[k]} scale={scale} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="ledger-mv">
              <th scope="row">Mv</th>
              <td className="ledger-base">{c.bases.mv}</td>
              <td className={`ledger-boost ${sign(c.boosts.mv)}`}>
                {fmt(c.boosts.mv, "boosts")}
                <MountMark value={c.mount_boosts.mv} />
              </td>
              <td className="ledger-growth ledger-aside">Movement has no growth</td>
            </tr>
            <tr className="ledger-total">
              <th scope="row">Total</th>
              <td />
              <td className={`ledger-boost ${sign(boostTotal)}`} title="Sum of the nine stat boosts (Mv not included)">{fmt(boostTotal, "boosts")}</td>
              <td className="ledger-growth" title="Sum of the nine growth changes">
                <span className={`growth-sum ${sign(growthTotal)}`}>{growthTotal ? `${growthTotal > 0 ? "+" : ""}${growthTotal}%` : "·"}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {trains && (
        <>
          <h3 className="class-subhead">Skills it trains</h3>
          <SkillChips gameClass={c} />
        </>
      )}
    </>
  );
}

/** What the class gives: its abilities while worn, then what mastering it teaches for good. */
function ClassAbilities({ c, data }: { c: GameClass; data: ReferenceData }) {
  const ability = (name: string) => data.abilities.find((a) => a.name === name);
  const art = data.combat_arts.find((a) => a.name === c.mastery_art);
  return (
    <>
      <h3 className="class-subhead">While in the class</h3>
      {c.abilities.length ? (
        <ul className="class-perks">
          {c.abilities.map((a) => (
            <li key={a}>
              <AbilityIcon name={a} />
              <span>
                <b><AbilityLink name={a} /></b>
                {ability(a) && <span className="class-perk-desc"><LinkedDescription text={ability(a)!.description} /></span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None</p>
      )}
      {(c.mastery_ability || c.mastery_art) && (
        <>
          <h3 className="class-subhead">Mastery rewards</h3>
          <p className="class-subnote">Unlocked through class mastery.</p>
          <div className="class-mastery">
            {c.mastery_ability && (
              <article className="mastery-tile">
                <span className="mastery-kind">Ability</span>
                <b>
                  <AbilityIcon name={c.mastery_ability} />
                  <AbilityLink name={c.mastery_ability} />
                </b>
                {ability(c.mastery_ability) && <p><LinkedDescription text={ability(c.mastery_ability)!.description} /></p>}
              </article>
            )}
            {c.mastery_art && (
              <article className="mastery-tile">
                <span className="mastery-kind">Combat art</span>
                <b>
                  <ArtIcon name={c.mastery_art} />
                  <ArtLink name={c.mastery_art} />
                </b>
                {art && <p>{artSummary(art)}</p>}
              </article>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** The atlas rows for a class's sprite: its body with the character's own head, their finished sprite where the class
 * has no body, else the body with a generic head. Null when the atlas has neither. */
function classLayers(index: SpriteIndex, classId: number, charId: number | undefined, female: boolean) {
  const bodies = index.classes[classId];
  const body = bodies && (female ? (bodies.f ?? bodies.m) : (bodies.m ?? bodies.f));
  const own = charId === undefined ? undefined : index.characters[charId];
  // Noble and Commoner have no body of their own: everyone wears their finished sprite there.
  if (body === undefined || ((classId === 0 || classId === 1) && own !== undefined)) {
    return own === undefined ? null : { row: own, head: null, mounted: false };
  }
  const head = charId === undefined ? undefined : index.heads.characters[charId];
  if (head === undefined && own !== undefined) return { row: own, head: null, mounted: false }; // no head apart from the sprite
  return { row: body, head: head ?? (female ? index.heads.f : index.heads.m), mounted: index.mounted.includes(body) };
}

/** A class's map sprite: its canonical unit, as the game draws them on the battle map. */
export function ClassSprite({ c, index, units, data, size }: { c: GameClass; index: SpriteIndex | null; units: Unit[]; data: ReferenceData; size: number }) {
  const [showIdentities] = useSpoiler("identities");
  const pick = CLASS_UNIT[c.name];
  const hideIdentity = c.name === "Death Knight" && !showIdentities;
  const key = pick && !hideIdentity ? characterPortraitKey(pick.who, units) : null;
  const who = pick && !hideIdentity ? data.characters.find((ch) => ch.key === pick.who) : undefined;
  const female = c.gender ? c.gender === "Female" : key ? key.endsWith("_f") : who?.gender === "Female";
  const layers = index && pick ? classLayers(index, pick.id, key ? portraitCharacterId(key) ?? undefined : undefined, !!female) : null;
  return (
    <span className="class-sprite" style={{ "--sprite-size": `${size}px` } as CSSProperties} title={who ? `${c.name} · ${who.name}` : c.name}>
      {index && layers ? (
        <svg viewBox="0 0 1 1" width={size} height={size} aria-hidden>
          <UnitSprite index={index} layers={layers} side="player" />
        </svg>
      ) : <TierIcon tier={c.tier} size={size} />}
      <span className="class-sprite-name">{who ? `${c.name}, shown as ${who.name}` : c.name}</span>
    </span>
  );
}

function requirementText(c: GameClass): string {
  return c.requirements.map((r) => `${SKILL_LABEL[r.skill]} ${r.rank}`).join(c.requirement_any ? " or " : ", ");
}

/** A class's skill requirements as skill icons, each with its rank, joined by "or" when any one is enough. */
function Requirements({ c }: { c: GameClass }) {
  return (
    <span className="class-reqs" title={`${requirementText(c)}${c.requirement_any ? " (either)" : ""}`}>
      {c.requirements.map((r, i) => (
        <Fragment key={r.skill}>
          {i > 0 && c.requirement_any && <span className="class-reqs-or">or</span>}
          <span className="class-req">
            <SkillIcon skill={r.skill} title={SKILL_LABEL[r.skill]} />
            <span className="class-req-rank"><RankIcon rank={r.rank} /></span>
          </span>
        </Fragment>
      ))}
    </span>
  );
}
