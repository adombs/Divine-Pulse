/** The battle at a glance, on one screen: the map with its replay, your units, the log down the right, and the outlook
 * and key numbers under them. All of it follows the replay; picking a log row sends the replay there. The log and the
 * replay are one chronology of the battle (chronicle.ts), Divine Pulse uses and the actions they undid included. */
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, type Battle, type BattleBookmark } from "../../api";
import { currentBookmarks, putBackBookmark, rememberBookmarks, toggleBookmark } from "../../bookmarks";
import { ToastContext } from "../Toasts";
import { chronicle, fallBeat } from "./chronicle";
import { OverviewMap } from "./Minimap";
import { DangerZoneControl, HeatmapOptions, legendOnMap, useMapLayers } from "./MapLayers";
import type { Item } from "./model";
import { LogView } from "./LogTab";
import { KeyStats, OutlookCard, TrendChart } from "./parts";
import { beatOf, replayStats, useReplay } from "./replay";
import { UnitStatus } from "./UnitStatus";
import { rowBeat } from "../../logSearch";

export function OverviewTab({ battle, items, seconds, fell = null, moment = null }: { battle: Battle; items: Item[]; seconds: number; fell?: string | null; moment?: string | null }) {
  const chron = useMemo(() => chronicle(battle), [battle]);
  // Bookmarks (#342): a recorded battle's, saved at once; put back as they were if saving fails.
  const [marks, setMarks] = useState<BattleBookmark[]>(() => currentBookmarks(battle));
  useEffect(() => setMarks(currentBookmarks(battle)), [battle]);
  const markKeys = useMemo(() => new Set(marks.map((b) => b.key)), [marks]);
  // With the bookmarks as they are now, so a row starred here can be jumped to at once.
  const replay = useReplay(battle, chron, { bookmarks: marks });
  // Opened at a unit's fall: the replay goes to that step (and the log highlights its row), once per link.
  const sought = useRef<string | null>(null);
  useEffect(() => {
    if (!fell || sought.current === fell) return;
    sought.current = fell;
    const beat = fallBeat(chron, fell);
    if (beat !== null) replay.seek(beat);
  }, [fell, chron]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened at a log row (a log search's result): the replay goes to its beat, once per link.
  const soughtRow = useRef<string | null>(null);
  useEffect(() => {
    if (!moment || soughtRow.current === moment) return;
    soughtRow.current = moment;
    const beat = rowBeat(chron.items, moment);
    if (beat !== null) replay.seek(beat);
  }, [moment, chron]); // eslint-disable-line react-hooks/exhaustive-deps
  const marksNow = useRef(marks);
  marksNow.current = marks;
  const toasts = useContext(ToastContext);
  const saveMarks = (next: BattleBookmark[]) => {
    const before = marksNow.current;
    marksNow.current = next;
    setMarks(next);
    api.setBookmarks(battle.run_id, battle.id, next).then((r) => { rememberBookmarks(battle.id, r.bookmarks); setMarks(r.bookmarks); }, () => {
      marksNow.current = before;
      setMarks(before);
      toasts?.push({ kind: "error", title: "Couldn't save the bookmark", body: "Try again in a moment." });
    });
  };
  const onBookmark = battle.active ? undefined : (item: Item) => {
    const gone = marks.find((b) => b.key === item.key);
    saveMarks(toggleBookmark(marks, item));
    // Un-starring loses the label written for the moment too: Undo puts the bookmark back as it was (#372).
    if (gone) toasts?.push({ kind: "ok", title: "Removed the bookmark", body: gone.label ? `“${gone.label}”` : undefined, ttl: 9000, action: { label: "Undo", run: () => saveMarks(putBackBookmark(marksNow.current, gone)) } });
  };
  const layers = useMapLayers(battle, items);
  // The layers are chosen in the map's legend; with the legend off the map (Settings), under the units list.
  const [onMap] = useState(legendOnMap);
  const stats = replayStats(battle, replay, seconds);
  const chance = stats.chance;
  // The history position the replay is at, when that is on the timeline that stands (the last segment).
  const beat = replay.at === null ? null : replay.beats[replay.at];
  const standing = beat && beat.pos !== null && beat.segment === chron.pulses.length ? beat.pos : null;
  return (
    <div className="overview">
      <div className="overview-map">
        <OverviewMap battle={battle} replay={replay} layers={layers} />
      </div>
      {/* The units list, with the heatmap's options under it while it is on (its switch is with the map's tools), and the
          danger zone when the legend isn't over the map. */}
      <div className="overview-units">
        <div className="overview-units-list">
          <UnitStatus battle={battle} replay={replay} />
        </div>
        <HeatmapOptions battle={battle} layers={layers} />
        {!onMap && <DangerZoneControl battle={battle} layers={layers} live={replay.at === null && !!battle.active} />}
      </div>
      <div className="overview-log log-scroll">
        <LogView
          battle={battle}
          items={items}
          shown={chron.log}
          current={replay.at}
          complete={chron.complete}
          pulses={chron.pulses}
          standing={standing}
          bookmarks={markKeys}
          onBookmark={onBookmark}
          onJump={(pulse) => {
            if (pulse.beat !== null) replay.seek(pulse.beat);
          }}
          onSelect={(item) => {
            const i = beatOf(item);
            if (i !== null) replay.seek(i);
          }}
        />
      </div>
      <div className="overview-cards">
        {battle.outlook && chance !== null ? (
          <OutlookCard
            outlook={stats.at === null ? battle.outlook : { ...battle.outlook, chance, factors: [] }}
            trend={battle.trend}
            seconds={seconds}
            events={battle.events}
            at={stats.at}
          />
        ) : (
          chance !== null && (
            <div className={`outlook ${toneOf(chance)}`}>
              <div className="outlook-head">
                <span className="outlook-label">Outlook</span>
                <span className="outlook-pct">{Math.round(chance * 100)}%</span>
                <span className="muted">{stats.at === null ? "at the end" : "at this step"}</span>
              </div>
              <TrendChart trend={battle.trend} seconds={battle.seconds} events={battle.events} at={stats.at} />
            </div>
          )
        )}
        {/* The outlook has a card of its own beside these. */}
        <KeyStats battle={battle} seconds={seconds} except={["Outlook"]} numbers={stats.numbers} />
      </div>
    </div>
  );
}

export const toneOf = (chance: number) => (chance >= 0.7 ? "good" : chance >= 0.4 ? "even" : "bad");
