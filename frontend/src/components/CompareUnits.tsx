/**
 * The Roster's Compare units window: two to four units side by side, with the best figure in each row marked. Stats
 * and eBST follow the Roster (Base or On screen, and Compare as); growths come from the Archive (story classes only
 * once shown); the run's figures from its finished battles. The arithmetic is in unitComparison.ts.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./compare-units.css";
import { Fragment, useMemo, useState } from "react";
import type { Unit, ValueKey } from "../api";
import { openRosterWindow, useRosterWindow } from "../useRosterWindow";
import { useRunBattles } from "../runBattles";
import { characterStats } from "./battle/stats";
import { useGrowthLookup } from "../useGrowthLookup";
import { useReference } from "../reference/types";
import { characterKeyOfUnit } from "../portraits";
import { comparePicksKey, compareUnits, initialPicks, MAX_COMPARED, MIN_COMPARED, picksFrom, readKeptPicks, togglePick, type ComparedUnit } from "../unitComparison";
import { keepChoice, storedRaw } from "../keptChoices";
import { useNav } from "../nav";
import { fmtScore } from "../score";
import { Icon, IconButton } from "./Icon";
import { BattlesReadError } from "./BattlesReadError";
import { ClassLink, UnitLink } from "./Links";
import { Modal } from "./Modal";
import { Portrait } from "./ui";
import { useGameFeatures } from "../gameContext";

interface Props {
  /** The Roster's units in its order (the window lists them in that order). */
  units: Unit[];
  runId: string;
  /** The unit picked on the Roster, compared first. */
  current: string | null;
  part2: boolean;
  /** Each unit's stat values and eBST as the Roster shows them now. */
  valuesOf: (u: Unit) => Partial<Record<ValueKey, number>>;
  ebstOf: (u: Unit) => number;
  fmtEbst: (n: number) => string;
  /** What the stat values are ("Base", "On screen") and the eBST setup, when the Roster compares everyone as one. */
  valuesLabel: string;
  lensName: string | null;
  /** Changes when a battle ends, to read the run's figures again. */
  battleVersion: number;
}

export function CompareUnitsButton(props: Props) {
  const [shown, setOpen] = useRosterWindow("compare-units");
  const enough = props.units.length >= MIN_COMPARED;
  return (
    <>
      <button type="button" className="btn small compare-units-open" onClick={() => setOpen(true)} disabled={!enough} title={enough ? "Two to four units side by side" : "Needs two units on the Roster"}>
        <Icon name={CONCEPT_ICON.characters} /> Compare units
      </button>
      {shown && enough && <CompareUnitsWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The unit a card's Compare asked to start from, taken by the window as it opens. */
let startFrom: string | null = null;

/** Compare on a unit's card: opens the window with that unit and the next one in the Roster's order. */
export function CompareFromCardButton({ unitKey, name, enough }: { unitKey: string; name: string; enough: boolean }) {
  const nav = useNav();
  return (
    <IconButton
      icon={CONCEPT_ICON.characters}
      label={enough ? `Compare ${name} with the next unit` : "Compare units needs two units on the Roster"}
      disabled={!enough}
      className="card-compare"
      onClick={() => {
        startFrom = unitKey;
        openRosterWindow(nav, "compare-units");
      }}
    />
  );
}

export function CompareUnitsWindow({ units, runId, current, part2, valuesOf, ebstOf, fmtEbst, valuesLabel, lensName, battleVersion, onClose }: Props & { onClose: () => void }) {
  const listed = useMemo(() => units.map((u) => u.key), [units]);
  const [picks, setPicksState] = useState(() => {
    const from = startFrom;
    startFrom = null;
    const start = from ? picksFrom(listed, from) : initialPicks(listed, current, readKeptPicks(storedRaw(comparePicksKey(runId))));
    if (from) keepChoice(comparePicksKey(runId), start);
    return start;
  });
  const setPicks = (next: string[]) => {
    keepChoice(comparePicksKey(runId), next);
    setPicksState(next);
  };
  const read = useRunBattles(runId, battleVersion);
  const battles = read.state === "ready" ? read.battles : null;
  const lookup = useGrowthLookup();
  const ref = useReference();
  const game = useGameFeatures();
  const ran = useMemo(() => (battles ? new Map(characterStats(battles).map((c) => [c.key, c] as const)) : null), [battles]);

  const picked = picks.map((k) => units.find((u) => u.key === k)).filter((u): u is Unit => !!u);
  const sections = useMemo(() => {
    const compared: ComparedUnit[] = picked.map((u) => {
      // By the roster's character key first, so a renamed Byleth still has the Professor's growths.
      const key = characterKeyOfUnit(u);
      const character = !game.reference ? null : (key ? ref?.characters.find((c) => c.key === key) : undefined) ?? lookup.character(u.full_name || u.name) ?? lookup.character(u.name);
      const cls = game.reference && u.class_name ? lookup.classNamed(u.class_name) : null;
      const own = ran?.get(u.key);
      return {
        key: u.key,
        values: valuesOf(u),
        ebst: ebstOf(u),
        personal: character?.growths ?? null,
        cls: cls ? { name: u.class_name, growths: cls.growths } : null,
        skills: u.skills ?? {},
        level: u.level,
        exp: u.exp,
        weapons: u.weapon_ranks,
        mastered: u.mastered_classes ?? null,
        run: ran ? { score: u.score ?? 0, battles: own?.battles ?? 0, defeats: own ? own.defeats : 0, damage_dealt: own ? own.damage_dealt : 0, damage_taken: own ? own.damage_taken : 0 } : null,
      };
    });
    return compareUnits(compared, fmtEbst, game);
  }, [picked, lookup, ref, ran, valuesOf, ebstOf, fmtEbst, game]);

  const others = units.filter((u) => !picks.includes(u.key));
  const full = picks.length >= MAX_COMPARED;

  return (
    <Modal
      open
      onClose={onClose}
      title="Compare units"
      icon={<Icon name={CONCEPT_ICON.characters} />}
      wide
      className="compare-units"
      actions={
        <label className="compare-units-add">
          <span>Add a unit</span>
          <select
            value=""
            disabled={full || !others.length}
            title={full ? `At most ${MAX_COMPARED} units at once` : undefined}
            onChange={(e) => e.target.value && setPicks(togglePick(picks, e.target.value))}
          >
            <option value="">{full ? `${MAX_COMPARED} units at most` : "Choose…"}</option>
            {others.map((u) => <option key={u.key} value={u.key}>{u.name}{u.class_name ? ` (${u.class_name})` : ""}</option>)}
          </select>
        </label>
      }
    >
      {picked.length < MIN_COMPARED && <p className="muted" role="status">Add {picked.length ? "another unit" : "two units"} to compare.</p>}
      <div className="table-wrap">
        <table className="compare-units-table" style={{ ["--compared" as string]: picked.length }}>
          <thead>
            <tr>
              <th className="left" scope="col"><span className="sr-only">Figure</span></th>
              {picked.map((u) => (
                <th key={u.key} scope="col" className="compare-units-who">
                  <div className="compare-units-face">
                    <Portrait unit={u} part2={part2} size={40} />
                    <IconButton icon={CONCEPT_ICON.close} label={`Stop comparing ${u.name}`} onClick={() => setPicks(togglePick(picks, u.key))} />
                  </div>
                  <b><UnitLink unitKey={u.key} name={u.name} /></b>
                  {u.class_name && <span className="muted small"><ClassLink name={u.class_name} /></span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((section) => (
              <Fragment key={section.id}>
                <tr className="compare-units-section">
                  <th colSpan={picked.length + 1} scope="rowgroup">
                    {section.title}
                    {section.id === "stats" && <span className="muted small"> · {valuesLabel}{lensName ? `, eBST as ${lensName}` : ""}</span>}
                    {section.id === "run" && read.state === "loading" && <span className="muted small"> · reading the run's battles…</span>}
                    {section.id === "run" && read.state === "error" && <BattlesReadError onRetry={read.retry} />}
                  </th>
                </tr>
                {section.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="left" title={row.title}>{row.label}</th>
                    {row.cells.map((cell, i) => {
                      const shown = cell.value === null ? "—" : cell.text ?? (section.id === "run" && row.id === "score" ? fmtScore(cell.value) : String(cell.value));
                      return (
                        <td key={picked[i].key} className={`num${row.best[i] ? " best" : ""}`} title={cell.title}>
                          {shown}
                          {row.best[i] && <span className="sr-only"> (best)</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
