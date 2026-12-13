/**
 * The mini battle window (#344): the desktop app's small window that stays above the game. Turn and phase, Divine
 * Pulse charges, each of your units' HP with its risk marks, and the last few log rows, kept current as the battle
 * goes. main.tsx shows it in place of the app when the page is opened with ?mini.
 */
import { useCallback, useEffect, useState } from "react";
import { api, type Battle } from "../../api";
import { CONCEPT_ICON } from "../../icons/concepts";
import { miniView } from "../../miniBattle";
import { useEvents } from "../../useEvents";
import { Icon } from "../Icon";
import { HpBar } from "./HpBar";
import { armyFlags, Flags } from "./marks";
import "./mini-battle.css";

export function MiniBattle() {
  const [battle, setBattle] = useState<Battle | null>(null);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(() => {
    void api.battle()
      .then((r) => { setBattle(r.battle?.active ? r.battle : null); setLoaded(true); })
      .catch(() => setLoaded(true)); // a passing failure keeps the last battle shown
  }, []);
  useEffect(load, [load]);
  const connected = useEvents({ hello: load, battle: load });
  useEffect(() => { document.title = "Divine Pulse battle"; }, []);

  if (!battle) {
    return (
      <main className="mini-battle empty">
        <p>{!loaded ? "Loading…" : connected ? "No battle in progress. This window follows the next one." : "Waiting for Divine Pulse…"}</p>
      </main>
    );
  }
  const view = miniView(battle);
  return (
    <main className="mini-battle" aria-label="Battle in progress">
      <header className="mini-battle-head">
        <span className="mini-turn"><Icon name={CONCEPT_ICON.turn} />Turn {view.turn ?? "—"}</span>
        {view.phase && <span className="mini-phase">{view.phase}</span>}
        <span className="mini-pulse" title={view.charges !== null ? `${view.pulsesUsed} used` : "Times used"}>
          <Icon name={CONCEPT_ICON.pulse} />{view.charges ?? view.pulsesUsed} {view.charges !== null ? "left" : "used"}
        </span>
      </header>
      <ul className="mini-units" aria-label="Your units">
        {view.units.map(({ unit, risk }) => (
          <li key={unit.key} className={!unit.on_map || (unit.hp !== null && unit.hp <= 0) ? "gone" : undefined}>
            <span className="mini-name">{unit.name}</span>
            <Flags flags={armyFlags(unit, risk)} />
            <HpBar hp={unit.hp} max={unit.now.hp ?? null} />
          </li>
        ))}
      </ul>
      {view.log.length > 0 && (
        <ol className="mini-log" aria-label="Latest actions">
          {view.log.map((row, i) => <li key={`${row.t}-${i}`}>{row.text}</li>)}
        </ol>
      )}
    </main>
  );
}
