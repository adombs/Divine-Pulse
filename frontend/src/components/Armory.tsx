/**
 * The Roster's Armory window: everything the army carries, grouped by kind (armory.ts), with who carries each, the uses
 * left of full and a total per kind. Filters keep only what is low on uses (the Before battle check's limit) or what a
 * carrier's rank is too low to wield. A carrier's name opens them on the Roster, and a weapon's or item's its Archive entry.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import "./armory.css";
import { useMemo } from "react";
import type { Unit } from "../api";
import { useRosterWindow } from "../useRosterWindow";
import { armory, carrierCount, entryTotal, GROUP_LABEL, type ArmoryFilter } from "../armory";
import { readLimits, type BeforeBattleLimits } from "../beforeBattle";
import { readKeptOne, useKept } from "../keptChoices";
import { useReference } from "../reference/types";
import { useGameFeatures } from "../gameContext";
import { Icon } from "./Icon";
import { GearIcon } from "./battle/gameIcons";
import { EquipMark } from "./EquipMark";
import { ItemLink, UnitLink } from "./Links";
import { Modal } from "./Modal";
import { GroupRow, WindowEmpty, WindowTable } from "./rosterWindowParts";
import { Portrait, Segmented } from "./ui";

/** The Before battle window's limits (BeforeBattle.tsx), so "low" means the same in both. */
const LIMITS_KEY = "divine-pulse-before-battle-limits";

interface Props {
  units: Unit[];
  part2: boolean;
}

export function ArmoryButton(props: Props) {
  const [open, setOpen] = useRosterWindow("armory");
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="Every weapon and item the army carries">
        <Icon name={CONCEPT_ICON.weapon} /> Armory
      </button>
      {open && <ArmoryWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function ArmoryWindow({ units, part2, onClose }: Props & { onClose: () => void }) {
  const ref = useReference();
  const [limits] = useKept<BeforeBattleLimits>(LIMITS_KEY, (raw) => readLimits(raw ? parse(raw) : null));
  // The filter is kept between visits, like the other windows' choices.
  const [kept, setFilter] = useKept<ArmoryFilter>("divine-pulse-armory-filter", (raw) => readKeptOne<ArmoryFilter>(raw, ["all", "low", "below-rank"], "all"));
  // Weapon ranks and full uses come from the game's reference; without it there is none to be too low.
  const { reference } = useGameFeatures();
  const filter = !reference && kept === "below-rank" ? "all" : kept;
  const shown = useMemo(() => {
    const items = new Map((reference ? ref?.items ?? [] : []).map((i) => [i.name, i] as const));
    const of = (f: ArmoryFilter) => armory(units, (name) => items.get(name)?.rank, limits.usesAtMost, f, (name) => items.get(name)?.uses);
    return { all: of("all"), low: of("low"), "below-rank": of("below-rank") };
  }, [units, ref, reference, limits.usesAtMost]);
  const sections = shown[filter];
  const read = units.some((u) => u.inventory);
  return (
    <Modal
      open
      onClose={onClose}
      title="Armory"
      wide
      className="armory-window"
      actions={
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            ["all", "Everything"],
            ["low", `Low on uses (${carrierCount(shown.low)})`, `Weapons with ${limits.usesAtMost} uses or fewer${reference ? " (set in Before battle)" : ""}, items on their last use`],
            ...(reference ? [["below-rank", `Rank too low (${carrierCount(shown["below-rank"])})`, "Weapons their carrier can't wield yet"] as const] : []),
          ]}
        />
      }
    >
      {!read ? (
        <WindowEmpty>Inventories are read from the game while it runs</WindowEmpty>
      ) : !sections.length ? (
        <WindowEmpty>{filter === "low" ? "Nothing is low on uses" : filter === "below-rank" ? "Everyone can wield what they carry" : "The army carries nothing"}</WindowEmpty>
      ) : (
        <WindowTable className="armory-table" label="Armory">
          <thead>
            <tr>
              <th className="left" scope="col">Name</th>
              {reference && <th scope="col">Rank</th>}
              <th scope="col">Carried</th>
              <th scope="col">Uses left</th>
              <th className="left" scope="col">Carried by</th>
            </tr>
          </thead>
          {sections.map((s) => (
            <tbody key={s.group}>
              <GroupRow columns={reference ? 5 : 4}>{GROUP_LABEL[s.group]}</GroupRow>
              {s.entries.map((e) => (
                <tr key={e.name}>
                  <td className="left"><span className="armory-name"><GearIcon kind={e.group === "item" || e.group === "equipment" || e.group === "other" ? e.group : "weapon"} name={e.name} /><span className="who-name"><ItemLink name={e.name} /></span></span></td>
                  {reference && <td className="num">{e.rank ?? <span className="quiet">—</span>}</td>}
                  <td className="num">{e.carriers.length}</td>
                  <td className="num">{entryTotal(e) || <span className="quiet">—</span>}</td>
                  <td className="left wrap">
                    <span className="armory-carriers">
                      {e.carriers.map((c, i) => (
                        <span key={`${c.unit.key}-${i}`} className="armory-carrier">
                          <Portrait unit={c.unit} part2={part2} size={26} />
                          <UnitLink unitKey={c.unit.key} name={c.unit.name} />
                          {c.equipped && <span className="equip-mark-wrap" title="Equipped" role="img" aria-label="Equipped"><EquipMark /></span>}
                          {e.group !== "equipment" && !c.endless && <span className={c.low ? "warn" : "quiet"} title={c.low ? "Low on uses" : undefined}>{c.full ? `${c.uses}/${c.full}` : c.uses}</span>}
                          {c.belowRank && <Icon name={CONCEPT_ICON.warning} className="warn" title={`${c.unit.name} needs rank ${e.rank}`} />}
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </WindowTable>
      )}
    </Modal>
  );
}
