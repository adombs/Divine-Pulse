"""The fight-pairing check, a developer tool: while the game's history is read, the fights are also worked out without it
(gamemem/pairing.py), and the two are compared in a report when the battle ends. Used by tests/test_battle_captures.py
against a battle recorded from your own game (helpers/captures.py); the app itself never runs it."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from app.battle import STEP_ATTACK, STEP_DEFEAT, Battle, BattleSample, BattleTracker


class PairingCheck(BattleTracker):
    """A BattleTracker that also works out each read's fights without the history and, at `end`, writes the comparison
    to `<check_dir>/<run>-<battle>.json` and keeps it in `report`."""

    def __init__(self, check_dir: Path) -> None:
        self.check_dir = check_dir
        self.report: dict | None = None
        super().__init__()

    def _reset_history(self) -> None:
        super()._reset_history()
        self.shadow: list[dict] = []  # fights worked out alongside the history

    def _apply_history(self, sample: BattleSample, t: float, rewound: bool) -> bool:
        if not rewound and self._last is not None:
            self._shadow_pair(self._last, sample, t)
        return super()._apply_history(sample, t, rewound)

    def _branch_off(self, keep: int, t: float) -> None:
        # The check scores the timeline that stands: what was worked out after the point time went back to is dropped.
        since = (self._history_times[keep - 1] if keep <= len(self._history_times) else t) if keep else 0.0
        self.shadow = [f for f in self.shadow if f["t"] < since]
        super()._branch_off(keep, t)

    def end(self, at: datetime | None = None) -> Battle | None:
        if self.battle is not None:
            self.report = self._compare()
            self.check_dir.mkdir(parents=True, exist_ok=True)
            name = f"{self.battle.run_id}-{self.battle.id}.json"
            (self.check_dir / name).write_text(json.dumps(self.report, indent=1), "utf-8")
        return super().end(at)

    def _shadow_pair(self, last: BattleSample, sample: BattleSample, t: float) -> None:
        result = self._work_out(last, sample)
        if result is None:
            return
        slots = {**last.army_slots, **sample.army_slots}

        def uid(slot: int | None) -> str | None:
            return None if slot is None else f"a:{slots[slot]}" if slot in slots else f"e:{slot}"

        for f in result.fights:
            self.shadow.append(
                {
                    "t": round(t, 1),
                    "turn": sample.turn,
                    "attacker": uid(f.attacker),
                    "defender": uid(f.defender),
                    "attacker_lost": f.attacker_lost,
                    "defender_lost": f.defender_lost,
                    "defeated": uid(f.defeated),
                    "confidence": f.confidence,
                    "exact": result.exact,
                    "partial": result.partial,
                    "candidates": result.candidates,
                }
            )

    def _compare(self) -> dict:
        """Compare the fights worked out alongside the history with the history's own."""
        battle = self.battle
        assert battle is not None
        truth = []
        state: dict[str, int] = {}
        for step in self._history:
            changes = {}
            for u in step.units:
                if u.uid in state:
                    changes[u.uid] = u.hp - state[u.uid]
                state[u.uid] = u.hp
            if (
                step.phase_start
                or step.target is None
                or changes.get(step.target, 0) > 0
                or self.support.support_spell(step)
            ):
                continue  # (healing and other staves have a target too)
            if (
                step.action in (STEP_ATTACK, STEP_DEFEAT)
                or changes.get(step.target, 0) < 0
                or changes.get(step.actor or "", 0) < 0
            ):
                truth.append({"turn": step.turn, "attacker": step.actor, "defender": step.target, "action": step.action})
        unmatched = list(range(len(truth)))
        buckets: dict[str, list[int]] = {"under 0.6": [0, 0], "0.6-0.9": [0, 0], "0.9 and over": [0, 0]}
        pair_right = attacker_right = 0
        for f in self.shadow:
            same = [i for i in unmatched if {truth[i]["attacker"], truth[i]["defender"]} == {f["attacker"], f["defender"]}]
            # The same two units can fight again: the one on the same turn, started by the same side, first.
            match = min(
                same,
                key=lambda i: (truth[i]["turn"] != f["turn"], truth[i]["attacker"] != f["attacker"], i),
                default=None,
            )
            right = match is not None and truth[match]["attacker"] == f["attacker"]
            if match is not None:
                unmatched.remove(match)
                pair_right += 1
                attacker_right += right
            f["right"] = right
            bucket = "under 0.6" if f["confidence"] < 0.6 else "0.6-0.9" if f["confidence"] < 0.9 else "0.9 and over"
            buckets[bucket][0] += right
            buckets[bucket][1] += 1
        return {
            "battle": battle.id,
            "run": battle.run_id,
            "divine_pulses": battle.divine_pulses,
            "summary": {
                "history_fights": len(truth),
                "worked_out": len(self.shadow),
                "pair_right": pair_right,
                "attacker_right": attacker_right,
                "missed": len(unmatched),
                "right_by_confidence": {k: f"{r} of {n}" for k, (r, n) in buckets.items()},
            },
            "worked_out": self.shadow,
            "history": truth,
            "missed": [truth[i] for i in unmatched],
        }
