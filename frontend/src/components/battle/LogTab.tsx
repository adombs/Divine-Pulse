/**
 * The battle's log, on the Overview: one chronology of everything that happened, undone actions included, with a row
 * where each Divine Pulse was used, as a list or the timelines as a tree. The picker in the corner jumps to where a
 * Divine Pulse was used; it never changes what the log shows. Another picker follows one unit: only the rows it took
 * part in (logUnit.ts), as a list. Picking a row sends the replay there. Copy as text puts the whole log, the open
 * turn or the followed unit's rows on the clipboard (logText.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { readKeptOne, useKept } from "../../keptChoices";
import type { Battle } from "../../api";
import { Section } from "../layout";
import { Segmented } from "../ui";
import type { Pulse } from "./chronicle";
import { Item, timelineColumns } from "./model";
import { ItemList, useBattleNav } from "./parts";
import { logPeople, unitRows, type LogPerson } from "./logUnit";
import { Timelines } from "./Timelines";
import { logAsText, openTurn, type LogTextFormat } from "./logText";
import { battleName } from "./scenarios";

interface Props {
  battle: Battle;
  /** The timeline that stands (model.timeline), for the tree. */
  items: Item[];
  /** The log's rows (chronicle.log), the beat the replay is at (null: now), and what picking a row does. */
  shown: Item[];
  current: number | null;
  onSelect: (item: Item) => void;
  /** Every use of Divine Pulse, and what picking one does. */
  pulses: Pulse[];
  onJump: (pulse: Pulse) => void;
  /** Whether every use of Divine Pulse can be replayed on the map. */
  complete: boolean;
  /** Where the replay is on the timeline that stands (a history position), for the tree; null elsewhere. */
  standing: number | null;
  /** Bookmarked rows and what the star on a row does (recorded battles only). */
  bookmarks?: ReadonlySet<string>;
  onBookmark?: (item: Item) => void;
}

export function LogView({ battle, items: timeline, shown, current, onSelect, pulses, onJump, complete, standing, bookmarks, onBookmark }: Props) {
  // Each pick is numbered, so picking a Divine Pulse in the tree replays it even when it was picked before.
  const [jumps, setJumps] = useState<{ pulse: number; n: number } | null>(null);
  // The timelines as a tree (needs the game's history positions).
  const columns = useMemo(() => timelineColumns(battle, timeline), [battle, timeline]);
  // List or Tree, kept from one battle to the next; a battle that can't be drawn as a tree still shows the list.
  const [layout, setLayout] = useKept<"list" | "tree">("divine-pulse-log-layout", (raw) => readKeptOne<"list" | "tree">(raw, ["list", "tree"], "list"));
  // One unit followed through the log, for this battle only; the whole log again when it opens another.
  const [follow, setFollow] = useState<string | null>(null);
  useEffect(() => setFollow(null), [battle.id]);
  const { people } = useBattleNav();
  const choices = useMemo(() => logPeople(shown, people), [shown, people]);
  const followed = follow && choices.some((c) => c.id === follow) ? follow : null;
  const rows = useMemo(() => unitRows(shown, followed), [shown, followed]);
  // Following shows the list: the tree draws every timeline whole.
  const asTree = layout === "tree" && columns !== null && !followed;

  const tools = (
    <span className="log-tools">
      {columns && (
        <Segmented<"list" | "tree">
          label="View"
          size="mini"
          value={layout}
          onChange={setLayout}
          options={[
            ["list", "List"],
            ["tree", "Tree"],
          ]}
        />
      )}
      <FollowPicker choices={choices} value={followed} onChange={setFollow} />
      <PulsePicker
        pulses={pulses}
        onChange={(pulse) => {
          onJump(pulse);
          setJumps((j) => ({ pulse: pulse.index + 1, n: (j?.n ?? 0) + 1 }));
        }}
      />
    </span>
  );

  return (
    <Section title="Log" right={tools}>
      {!complete && <p className="muted">Map replay of the undone actions is unavailable in an older recording.</p>}
      {asTree ? (
        <Timelines columns={columns} current={standing} jump={jumps} />
      ) : (
        <ItemList items={rows} current={current} live={battle.active} empty={followed ? "Nothing logged for this unit yet." : "Nothing logged yet."} onSelect={onSelect} bookmarks={bookmarks} onBookmark={onBookmark} />
      )}
      <div className="log-footer">
        <CopyLogPicker
          title={battleName(battle).title}
          all={shown}
          rows={rows}
          turn={openTurn(shown, current)}
          followed={followed ? choices.find((c) => c.id === followed)?.name ?? null : null}
        />
      </div>
    </Section>
  );
}

/** Follows one unit through the log, or everyone. */
function FollowPicker({ choices, value, onChange }: { choices: LogPerson[]; value: string | null; onChange: (id: string | null) => void }) {
  const army = choices.filter((c) => c.army);
  const others = choices.filter((c) => !c.army);
  return (
    <select className="log-follow" aria-label="Follow one unit in the log" value={value ?? ""} disabled={!choices.length} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Everyone</option>
      {army.length > 0 && <optgroup label="Your army">{army.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
      {others.length > 0 && <optgroup label="Others">{others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
    </select>
  );
}

type CopyScope = "all" | "turn" | "unit";

/** Copies the log as text: the whole log, the open turn or the followed unit's rows, plain or as Markdown. Like the
 * Divine Pulse picker it keeps no value; its first line says when the copy is done. */
function CopyLogPicker({ title, all, rows, turn, followed }: { title: string; all: Item[]; rows: Item[]; turn: number | null; followed: string | null }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (scope: CopyScope, format: LogTextFormat) => {
    const text =
      scope === "unit" ? logAsText(rows, format, { title: `${title}: ${followed}` })
      : scope === "turn" ? logAsText(all, format, { title: `${title}: turn ${turn}`, turn })
      : logAsText(all, format, { title });
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  const scopes: [CopyScope, string][] = [
    ["all", "The whole log"],
    ...(turn != null ? [["turn", `Turn ${turn}`] as [CopyScope, string]] : []),
    ...(followed ? [["unit", `${followed}'s rows`] as [CopyScope, string]] : []),
  ];
  return (
    <select
      className="log-copy"
      aria-label="Copy the log as text"
      value=""
      disabled={!all.some((r) => !r.heading)}
      onChange={(e) => {
        const [scope, format] = e.target.value.split(":") as [CopyScope, LogTextFormat];
        if (scope) copy(scope, format);
      }}
    >
      <option value="">{state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy as text…"}</option>
      <optgroup label="Plain text">
        {scopes.map(([s, label]) => <option key={s} value={`${s}:text`}>{label}</option>)}
      </optgroup>
      <optgroup label="Markdown, for forums and Discord">
        {scopes.map(([s, label]) => <option key={s} value={`${s}:markdown`}>{label}</option>)}
      </optgroup>
    </select>
  );
}

/** Always there: jumps to where a Divine Pulse was used. It keeps no value of its own, so the same one can be picked again. */
function PulsePicker({ pulses, onChange }: { pulses: Pulse[]; onChange: (pulse: Pulse) => void }) {
  return (
    <select
      className="log-pulse"
      aria-label="Jump to a Divine Pulse"
      value=""
      disabled={!pulses.length}
      onChange={(e) => {
        const pulse = pulses[Number(e.target.value)];
        if (pulse) onChange(pulse);
      }}
    >
      <option value="">{pulses.length ? "Jump to Divine Pulse…" : "No Divine Pulse used"}</option>
      {pulses.map((p) => (
        <option key={p.index} value={p.index}>
          Divine Pulse {p.index + 1}
          {p.turn !== null ? ` · Turn ${p.turn}` : ""}
        </option>
      ))}
    </select>
  );
}
