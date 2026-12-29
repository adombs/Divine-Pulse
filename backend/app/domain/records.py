"""Each finished battle of every run in a few fields, for personal bests across runs (the frontend's battleRecords.ts
picks the fewest turns and fastest clear of each battle). Set-aside battles aren't in a run's history, so they never
count; a battle with no scenario or turn read can't be compared and is left out."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from pydantic import BaseModel

from .battle import Battle


class BattleSummary(BaseModel):
    run_id: str
    run_name: str
    battle_id: str
    scenario: int
    quest: int | None = None
    map_name: str = ""
    turn: int
    seconds: float
    started_at: datetime
    divine_pulses: int = 0
    # The route the battle was on, as the Battle page names it ("vw"), so a chapter is numbered as on that route.
    route: str | None = None


def battle_summaries(
    run_id: str, run_name: str, battles: list[Battle], route_of: Callable[[Battle], str | None] = lambda _: None
) -> list[BattleSummary]:
    return [
        BattleSummary(
            run_id=run_id,
            run_name=run_name,
            battle_id=b.id,
            scenario=b.scenario,
            quest=b.quest,
            map_name=b.map_name,
            turn=b.turn,
            seconds=round(b.seconds(), 1),
            started_at=b.started_at,
            divine_pulses=b.divine_pulses,
            route=route_of(b),
        )
        for b in battles
        if b.ended_at is not None and b.scenario is not None and b.turn is not None
    ]
