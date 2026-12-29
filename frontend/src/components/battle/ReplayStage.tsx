/** The replay export window's parts (ReplayExport.tsx): its options tabs, the preview scaled to its column, and one frame of the video. */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Battle, RunRoute } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { CardBanner, RunIcon } from "../ui";
import { cornerStacks, CORNERS, overlaySizeStyle, type VideoLogOptions } from "../../exporting/videoLog";
import { fitReplayFrame } from "../../exporting/replayFrameFit";
import { CondensedLog } from "./CondensedLog";
import { RewindIndicator } from "./RewindIndicator";
import type { Chronicle } from "./chronicle";
import { MapCounts, Minimap, type Zoom } from "./Minimap";
import { ItemList } from "./parts";
import { beatOf, ReplayBanner, useReplay } from "./replay";
import { battleName, KIND_LABEL } from "./scenarios";
import { logBeside, TABS, type ExportTab, type Orientation } from "./replayExportOptions";
import type { Moment, StageLayout } from "./replayStageLayout";

/**
 * The options panel's tabs (role tablist / tab / tabpanel): Left and Right (and Up and Down) move between them, Home and
 * End go to the first and last. Only the open tab's panel is in the page, so the panel never needs to scroll.
 */
export function ExportTabs({ tab, onTab, children }: { tab: ExportTab; onTab: (tab: ExportTab) => void; children: Record<ExportTab, React.ReactNode> }) {
  const id = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: React.KeyboardEvent) => {
    const at = TABS.findIndex(([t]) => t === tab);
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? (at + 1) % TABS.length : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (at + TABS.length - 1) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(TABS[to][0]);
    refs.current[TABS[to][0]]?.focus();
  };
  return (
    <>
      <div className="export-tabs" role="tablist" aria-label="Video options" aria-orientation="horizontal" onKeyDown={onKey}>
        {TABS.map(([t, label]) => (
          <button
            key={t}
            ref={(el) => { refs.current[t] = el; }}
            type="button"
            role="tab"
            id={`${id}-tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`${id}-panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className={tab === t ? "on" : ""}
            onClick={() => onTab(t)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="export-panel" role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`}>
        {children[tab]}
      </div>
    </>
  );
}

/** Room around the frame (px), on every side. */
const ROOM_PAD = 14;

/** The video's frame at its real size, scaled down to the biggest the preview's column allows, with its transport bar
 * (`footer`) under it at the frame's width; the pair sits in the middle of the column rather than leaving the frame
 * floating in a room of its own. */
export function ScaledStage({ width, height, footer, children }: { width: number; height: number; footer: React.ReactNode; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const below = foot.current ? foot.current.offsetHeight + 10 : 0;
      setRoom([el.clientWidth, el.clientHeight - below]);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (foot.current) observer.observe(foot.current);
    measure();
    return () => observer.disconnect();
  }, []);
  const k = Math.max(0, Math.min((room[0] - ROOM_PAD * 2) / width, (room[1] - ROOM_PAD * 2) / height));
  const frame: [number, number] = [width * k, height * k];
  return (
    <div className="replay-export-preview" ref={box}>
      <div className="replay-export-room" style={{ width: frame[0] + ROOM_PAD * 2, height: frame[1] + ROOM_PAD * 2 }}>
        <div className="replay-export-screen" style={{ width: frame[0], height: frame[1] }}>
          <div style={{ position: "relative", width, height, transform: `scale(${k})`, transformOrigin: "0 0" }}>{children}</div>
        </div>
      </div>
      <div className="replay-export-foot" ref={foot} style={{ width: frame[0] + ROOM_PAD * 2 }}>{footer}</div>
    </div>
  );
}

interface StageProps {
  battle: Battle;
  chron: Chronicle;
  replay: ReturnType<typeof useReplay>;
  moment: Moment;
  orientation: Orientation;
  layout: StageLayout;
  log: VideoLogOptions;
  route: RunRoute | null;
  zoom: Zoom | null;
  time: number;
  ref?: React.Ref<HTMLDivElement>;
}

/** One frame of the video: the title strip, the map and the log. */
export function ReplayStage({ battle, chron, replay, moment, orientation, layout, log, route, zoom, time, ref }: StageProps) {
  const name = battleName(battle);
  // The log up to the step on the map: rows of later steps aren't shown yet (the newest is at the bottom). In a run
  // played together, each beat's rows come in as its own part plays.
  const upTo = replay.logged ?? moment.beat;
  const rows = useMemo(() => {
    const out = [];
    for (const item of chron.log) {
      const beat = beatOf(item);
      if (beat !== null && beat > upTo) break;
      out.push(item);
    }
    return out;
  }, [chron.log, upTo]);
  const shown = rows;
  const stacks = cornerStacks(log);
  const frameRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = frameRef.current;
    if (!root) return;
    const fit = () => fitReplayFrame(root);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    for (const node of root.querySelectorAll(".replay-stage-rows, .log-list")) observer.observe(node);
    return () => observer.disconnect();
  }, [shown, layout, log]);
  const date = new Date(battle.started_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  return (
    // The picture is taken of the outer box, exactly the frame's size.
    <div ref={ref} className="replay-stage-theme" inert>
    <div
      ref={frameRef}
      className={`replay-stage ${logBeside(orientation) ? "log-beside" : "log-under"} format-${orientation}${log.show ? "" : " no-log"}`}
      style={{ gridTemplateColumns: layout.columns, gridTemplateRows: layout.rows, gridTemplateAreas: layout.areas, gap: layout.gap }}
    >
      <header className="replay-stage-title">
        <CardBanner title={name.title} icon={<RunIcon route={route} />} />
        <div className="replay-stage-meta">
          <span className="replay-stage-facts">
            {[name.kind ? KIND_LABEL[name.kind] : null, name.place, date].filter(Boolean).join(" · ")}
          </span>
          <span className="replay-stage-credit">
            Divine Pulse <span>· by Adombs</span>
          </span>
        </div>
      </header>
      <div className="replay-stage-map map-frame">
        <Minimap
          board={replay.board}
          action={replay.action}
          animation={replay.animation}
          label={`The battle map at ${replay.label}`}
          zoom={zoom}
          annotations={log.annotations}
        />
        {replay.rewind && log.annotations.rewind && (
          <div className="rewind-badge" style={{ opacity: replay.rewind.badge, transform: `translate(-50%, -50%) scale(${0.85 + 0.15 * replay.rewind.badge})` }}>
            <RewindIndicator steps={replay.rewind.steps} elapsed={replay.rewind.elapsed} />
          </div>
        )}
      <div className="replay-stage-overlays">
        {CORNERS.map((corner) => (
          <div key={corner} className={`replay-stage-corner ${corner}`}>
            {stacks[corner].map((o) =>
              o === "condensed" ? (
                <CondensedLog key={o} entries={replay.condensed} lines={log.condensedLines} size={log.condensedSize} time={time} />
              ) : o === "counter" ? (
                <ReplayBanner key={o} replay={replay} size={log.counterSize} showTurn={log.counterTurn} showPhase={log.counterPhase} showStep={log.counterStep} className="in-corner" />
              ) : (
                <div key={o} className="replay-stage-counts" style={overlaySizeStyle(log.countsSize)} aria-label="Units on the map">
                  <MapCounts board={replay.board} includeZero={log.countsZero} />
                </div>
              ),
            )}
          </div>
        ))}
      </div>
      </div>
      {log.show && (
        <section className="replay-stage-log" aria-label="Log">
          <h3 className="replay-stage-log-title">
            <Icon name={CONCEPT_ICON.log} /> Log
          </h3>
          <div className="replay-stage-rows">
            <ItemList items={shown as typeof rows} current={replay.at} empty="The battle begins." />
          </div>
        </section>
      )}
    </div>
    </div>
  );
}
