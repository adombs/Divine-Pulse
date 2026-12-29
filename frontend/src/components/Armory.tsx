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
import { armory, entryTotal, GROUP_LABEL, type ArmoryFilter } from "../armory";
import { readLimits, type BeforeBattleLimits } from "../beforeBattle";
import { readKeptOne, useKept } from "../keptChoices";
import { useReference } from "../reference/types";
import { useGameFeatures } from "../gameContext";
import { plural } from "../format";
import { Icon } from "./Icon";
import { ItemLink } from "./Links";
import { Modal } from "./Modal";
import { Segmented } from "./ui";

/** The Before battle window's limits (BeforeBattle.tsx), so "low" means the same in both. */
const LIMITS_KEY = "divine-pulse-before-battle-limits";

interface Props {
  units: Unit[];
  onOpen: (key: string) => void;
}

export function ArmoryButton(props: Props) {
  const [open, setOpen] = useRosterWindow("armory");
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="Every weapon and item the army carries">
        <Icon name={CONCEPT_ICON.weapon} /> Armory
      </button>
      {open && <ArmoryWindow {...props} onOpen={props.onOpen} onClose={() => setOpen(false)} />}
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

export function ArmoryWindow({ units, onOpen, onClose }: Props & { onClose: () => void }) {
  const ref = useReference();
  const [limits] = useKept<BeforeBattleLimits>(LIMITS_KEY, (raw) => readLimits(raw ? parse(raw) : null));
  // The filter is kept between visits, like the other windows' choices.
  const [kept, setFilter] = useKept<ArmoryFilter>("divine-pulse-armory-filter", (raw) => readKeptOne<ArmoryFilter>(raw, ["all", "low", "below-rank"], "all"));
  // Weapon ranks come from the game's reference; without it there is none to be too low.
  const { reference } = useGameFeatures();
  const filter = !reference && kept === "below-rank" ? "all" : kept;
  const ranks = useMemo(() => new Map((reference ? ref?.items ?? [] : []).filter((i) => i.rank).map((i) => [i.name, i.rank!] as const)), [ref, reference]);
  const sections = useMemo(() => armory(units, (name) => ranks.get(name), limits.usesAtMost, filter), [units, ranks, limits.usesAtMost, filter]);
  const read = units.some((u) => u.inventory);
  const count = sections.reduce((n, s) => n + s.entries.length, 0);
  return (
    <Modal open onClose={onClose} title="Armory" icon={<Icon name={CONCEPT_ICON.weapon} />} className="armory-window">
      <div className="armory-bar">
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            ["all", "Everything"],
            ["low", "Low on uses", `${limits.usesAtMost} uses or fewer left${reference ? " (set in Before battle)" : ""}`],
            ...(reference ? [["below-rank", "Rank too low", "Carried by someone whose skill rank is below what it needs"] as const] : []),
          ]}
        />
        <span className="armory-note">What each unit carried when the game was last read. The convoy isn't read.</span>
      </div>
      {!read ? (
        <p className="armory-empty">No inventories read yet: they're read from the game while it runs.</p>
      ) : !count ? (
        <p className="armory-empty">{filter === "low" ? "Nothing is low on uses." : filter === "below-rank" ? "Everyone can wield what they carry." : "The army carries nothing."}</p>
      ) : (
        sections.map((s) => (
          <section key={s.group} className="armory-section">
            <h3>{GROUP_LABEL[s.group]} <small>{plural(s.entries.length, "kind")}</small></h3>
            <ul>
              {s.entries.map((e) => (
                <li key={e.name} className="armory-entry">
                  <span className="armory-name">
                    <b><ItemLink name={e.name} /></b>
                    {e.rank && e.rank !== "E" && <span className="armory-rank" title={`Needs ${e.rank} rank`}>{e.rank}</span>}
                    <span className="armory-total">{entryTotal(e)}</span>
                  </span>
                  <span className="armory-carriers">
                    {e.carriers.map((c, i) => (
                      <button
                        type="button"
                        key={`${c.unit.key}-${i}`}
                        className={`armory-carrier${c.low ? " low" : ""}${c.belowRank ? " below" : ""}`}
                        onClick={() => onOpen(c.unit.key)}
                        title={[c.equipped && "Equipped", c.low && "Low on uses", c.belowRank && `${c.unit.name}'s rank is below ${e.rank}`].filter(Boolean).join(" · ") || `Open ${c.unit.name} on the Roster`}
                      >
                        {c.belowRank && <Icon name={CONCEPT_ICON.warning} />}
                        {c.unit.name}{c.equipped ? " (E)" : ""}
                        {e.group !== "equipment" && <small>{c.full ? `${c.uses}/${c.full}` : c.uses}</small>}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Modal>
  );
}
