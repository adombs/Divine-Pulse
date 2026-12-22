"""A problem report the player can paste into an issue (Settings > About > Copy problem report): what the app knows
about itself, and the last warnings and errors from tracker.log, with the player's home folder and user name taken
out. Nothing here is sent anywhere; the player copies it."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

# A tracker.log line starts "2026-12-18 14:23:49,659 WARNING name: message".
_ENTRY = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3} (\w+) ")
_PROBLEMS = {"WARNING", "ERROR", "CRITICAL"}
MAX_LOG_LINES = 50


def problem_lines(log: Iterable[str], limit: int = MAX_LOG_LINES) -> list[str]:
    """The log's WARNING, ERROR and CRITICAL lines, each with the lines under it up to the next entry (a traceback,
    and the ones raised while handling it), blank lines left out, the newest `limit` lines kept."""
    out: list[str] = []
    keeping = False
    for raw in log:
        line = raw.rstrip("\r\n")
        entry = _ENTRY.match(line)
        if entry:
            keeping = entry[1] in _PROBLEMS
        if keeping and line.strip():
            out.append(line)
    return out[-limit:] if limit > 0 else []


def redact(text: str, home: str, user: str) -> str:
    """`text` with the home folder as "~" and the user name, wherever it is a folder in a path, as "<user>". Both
    slash directions, doubled backslashes (how Python quotes a path in an error) and any case, so a Windows path is
    caught however it is written."""
    folders = [re.escape(part) for part in re.split(r"[\\/]+", home.rstrip("\\/"))]
    if any(folders):
        text = re.sub(r"[\\/]+".join(folders) + r"(?![\w-])", "~", text, flags=re.IGNORECASE)
    if user:
        text = re.sub(rf"(?<=[\\/]){re.escape(user)}(?=[\\/]|$|[\s'\"`:;,)\]>])", "<user>", text, flags=re.IGNORECASE | re.MULTILINE)
    return text


def report_text(facts: Mapping[str, Any], problems: list[str], home: str, user: str) -> str:
    """The report: one "Name: value" line per fact (None shows as "unknown"), then the log's problems."""
    lines = ["Divine Pulse problem report", ""]
    lines += [f"{name}: {'unknown' if value is None else value}" for name, value in facts.items()]
    lines += ["", f"Recent warnings and errors from tracker.log ({len(problems)}):"]
    lines += problems or ["(none)"]
    return redact("\n".join(lines), home, user) + "\n"
