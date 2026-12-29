"""A problem report the player can paste into an issue (Settings > About > Copy problem report): what the app knows
about itself, and the last warnings and errors from tracker.log, with the player's home folder and user name taken
out. Nothing here is sent anywhere; the player copies it."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

# A tracker.log line starts "2026-12-18 14:23:49,659 WARNING name: message".
_LEVEL = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3} (WARNING|ERROR|CRITICAL) ")
MAX_LOG_LINES = 50


def problem_lines(log: Iterable[str], limit: int = MAX_LOG_LINES) -> list[str]:
    """The log's WARNING, ERROR and CRITICAL lines, each with the indented lines under it (a traceback), the newest
    `limit` lines kept."""
    out: list[str] = []
    keeping = False
    for raw in log:
        line = raw.rstrip("\r\n")
        if _LEVEL.match(line):
            keeping = True
            out.append(line)
        elif keeping and line and not line[0].isdigit():
            out.append(line)
        else:
            keeping = False
    return out[-limit:] if limit > 0 else []


def redact(text: str, home: str, user: str) -> str:
    """`text` with the home folder as "~" and the user name, wherever it is a folder in a path, as "<user>". Both
    slash directions and any case, so a Windows path written either way is caught."""
    if home:
        for form in {home, home.replace("\\", "/"), home.replace("/", "\\")}:
            text = re.sub(re.escape(form), "~", text, flags=re.IGNORECASE)
    if user:
        text = re.sub(rf"(?<=[\\/]){re.escape(user)}(?=[\\/]|$|\s)", "<user>", text, flags=re.IGNORECASE | re.MULTILINE)
    return text


def report_text(facts: Mapping[str, Any], problems: list[str], home: str, user: str) -> str:
    """The report: one "Name: value" line per fact (None shows as "unknown"), then the log's problems."""
    lines = ["Divine Pulse problem report", ""]
    lines += [f"{name}: {'unknown' if value is None else value}" for name, value in facts.items()]
    lines += ["", f"Recent warnings and errors from tracker.log ({len(problems)}):"]
    lines += problems or ["(none)"]
    return redact("\n".join(lines), home, user) + "\n"
