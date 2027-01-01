"""Phone companion routes, and which reads a paired phone may make.

Every `GET` route is in exactly one group (tests/test_companion.py fails when a new one isn't):

- COMPANION_READS: the run and the game as played, and what the app needs to start (settings and the game files'
  status, without anything of the PC). A paired phone may read these, and nothing else.
- PC_READS: what describes the PC (folders, disks, the install). Never for a phone.
- DOWNLOADS: whole-run files, and the shelf of builds. Not for a phone at first.

A route in no group is refused to a phone, which is the safe default.
"""

from __future__ import annotations

import json
import re
from typing import Protocol

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field

from .inputs import Body


class CompanionAccess(Protocol):
    """What the routes and the request checks need of the companion (infrastructure/companion.py)."""

    address: str | None
    error: str | None

    @property
    def enabled(self) -> bool: ...
    def token_ok(self, token: str | None) -> bool: ...
    def new_code(self) -> dict: ...
    def pair(self, code: str, name: str) -> str | None: ...
    def revoke(self, device_id: str) -> bool: ...
    def status(self) -> dict: ...


COMPANION_READS = frozenset({
    "/api/runs", "/api/runs/{run_id}/units", "/api/runs/{run_id}/plans", "/api/runs/{run_id}/ebst",
    "/api/runs/{run_id}/ruleset", "/api/battle", "/api/runs/{run_id}/battles", "/api/battles/records", "/api/auto",
    "/api/events", "/api/health",
    # The app needs these to start; a phone gets them without the PC's folders and window (api.py).
    "/api/settings", "/api/game-assets/status",
})
PC_READS = frozenset({
    "/api/about", "/api/report", "/api/save-backups", "/api/storage", "/api/game-assets/suggestions", "/api/memory/check", "/api/update", "/api/runs/deleted", "/api/companion",
})
DOWNLOADS = frozenset({
    "/api/runs/{run_id}/export", "/api/runs/{run_id}/battles/export", "/api/runs/{run_id}/battles/duplicates",
    "/api/backup",
    "/api/builds",  # the Planner's shelf: every run's, and only the PC changes plans
})
#: The header a paired device sends its token in (never a cookie: another site open on the phone could make the
#: browser send one).
TOKEN_HEADER = b"x-divine-pulse-token"
#: The one route an unpaired phone may call.
PAIR_PATH = "/api/companion/pair"

_PATTERNS = [re.compile("^" + re.sub(r"\\\{[a-z_]+\\\}", "[^/]+", re.escape(p)) + "$") for p in COMPANION_READS]


def companion_may_read(path: str) -> bool:
    return any(p.match(path) for p in _PATTERNS)


# What a paired phone gets of the game files' status: no folders, nothing of the PC.
PHONE_GAME_ASSETS = ("available", "created", "version", "outdated", "languages", "dlc")
# How far an import is, without its error, which can name a folder.
_PHONE_JOB = ("state", "phase", "done", "total", "source", "started")
#: The events a paired phone gets; any other stays on the PC, which is the safe default for a new one.
PHONE_EVENTS = frozenset({
    "hello", "runs_changed", "units_changed", "battle", "duplicate_battles", "auto", "roster_warning", "game_assets",
})


def phone_game_assets(status: dict) -> dict:
    return {key: status[key] for key in PHONE_GAME_ASSETS if key in status}


def phone_event(message: str) -> str | None:
    """An event as a paired phone may have it (`event: name\\ndata: json\\n\\n`), or None to keep it on the PC."""
    head, _, data = message.partition("\n")
    name = head.removeprefix("event: ")
    if name not in PHONE_EVENTS:
        return None
    if name != "game_assets":
        return message
    status = json.loads(data.removeprefix("data: "))
    job = {**{key: status["job"][key] for key in _PHONE_JOB if key in status["job"]}, "error": None}
    return f"event: {name}\ndata: {json.dumps({**phone_game_assets(status), 'job': job})}\n\n"


router = APIRouter(prefix="/api/companion")


class PairIn(Body):
    code: str = Field(min_length=1, max_length=12)
    name: str = Field("", max_length=40)


def _companion(request: Request) -> CompanionAccess:
    return request.app.state.runtime.companion


@router.get("")
def companion_status(request: Request) -> dict:
    return _companion(request).status()


@router.post("/code")
def companion_code(request: Request) -> dict:
    companion = _companion(request)
    if not companion.enabled:
        raise HTTPException(409, "Turn on Phone companion first.")
    if companion.address is None:
        raise HTTPException(409, companion.error or "Phone companion starts listening after a restart.")
    return companion.new_code()


@router.delete("/devices/{device_id}")
def companion_revoke(device_id: str, request: Request) -> None:
    if not _companion(request).revoke(device_id):
        raise HTTPException(404, "That device isn't paired.")


@router.post("/pair")
def companion_pair(body: PairIn, request: Request) -> dict:
    token = _companion(request).pair(body.code, body.name)
    if token is None:
        raise HTTPException(403, "That code isn't right, or it has run out. Make a new one on the PC.")
    return {"token": token}
