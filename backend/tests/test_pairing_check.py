"""The fight-pairing check (helpers/pairing_check.py) on made-up reads, so it runs without captures: the fights it works
out are scored against the history, and what time went back over is left out. The pairing itself is stubbed here;
tests/test_battle_captures.py runs the real one against a recorded battle."""

import json

from app.battle import STEP_ATTACK, BattleSample, BattleTracker, HistoryStep, StepUnit
from app.domain.combat import BattleUnit, Fight, Pairing
from helpers.pairing_check import PairingCheck
from test_battle import army, at

ME, FOE = "a:lysithea", "e:5"


class StubbedCheck(PairingCheck):
    def _work_out(self, last, sample):
        return Pairing((Fight(0, 5, 0, 20, 5, 0.95),), exact=True, candidates=1)


def step(actor=None, target=None, hp=(30, 20), phase_start=False) -> HistoryStep:
    return HistoryStep(1, 0, phase_start, STEP_ATTACK if target else 0x0B, actor, target, False, (StepUnit(ME, hp[0], 0, 0), StepUnit(FOE, hp[1], 1, 0)))


def sample(*history: HistoryStep) -> BattleSample:
    units = (BattleUnit(1, True, 16, 0, {"hp": 30}, hp=30, slot=0), BattleUnit(900, False, 10, 0, {"hp": 20}, hp=20, slot=5))
    return BattleSample((army(),), history=history, units=units, army_slots={0: "lysithea"})


START = step(phase_start=True)
FIGHT = step(ME, FOE, (30, 0))


def test_the_fights_worked_out_are_scored_against_the_history(tmp_path):
    check, plain = StubbedCheck(tmp_path), BattleTracker()
    for tracker in (check, plain):
        tracker.update(sample(START), "run", at(0))
        tracker.update(sample(START, FIGHT), "run", at(12))
    assert check.battle.log == plain.battle.log  # (the check changes nothing in the battle)
    check.end(at(20))
    report = json.loads(next(tmp_path.glob("run-*.json")).read_text("utf-8"))
    assert report == check.report
    assert report["summary"] == {
        "history_fights": 1,
        "worked_out": 1,
        "pair_right": 1,
        "attacker_right": 1,
        "missed": 0,
        "right_by_confidence": {"under 0.6": "0 of 0", "0.6-0.9": "0 of 0", "0.9 and over": "1 of 1"},
    }
    assert report["worked_out"][0]["attacker"] == ME and report["worked_out"][0]["defender"] == FOE


def test_fights_in_a_timeline_that_was_undone_are_left_out(tmp_path):
    check = StubbedCheck(tmp_path)
    check.update(sample(START), "run", at(0))
    check.update(sample(START, FIGHT), "run", at(12))
    check.update(sample(START, FIGHT, step(ME)), "run", at(14))
    check.update(sample(START), "run", at(20))  # a Divine Pulse back to before the fight
    assert len(check.battle.branches) == 1
    check.end(at(30))
    assert check.battle is None and check.report["summary"]["worked_out"] == 0
