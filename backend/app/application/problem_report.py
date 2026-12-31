"""A problem report the player can paste into an issue (Settings > About > Copy problem report): what the app knows
about itself, and the last warnings and errors from tracker.log, with the player's home folder and user name taken
out. Nothing here is sent anywhere; the player copies it."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any
from urllib.parse import quote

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


def _spellings(name: str) -> str:
    """A pattern for a folder name as a path may write it: as it is, percent-encoded, or as Windows' 8.3 short name
    ("Ada Lovelace" is "ADALOV~1", or "AD3F2A~1" once four names share the first)."""
    forms = {re.escape(name), re.escape(quote(name))}
    plain = re.sub(r"[ .]", "", name)
    if plain != name or len(name) > 8:
        forms.add(re.escape(plain[:6]) + r"~\d+")
        forms.add(re.escape(plain[:2]) + r"[0-9a-f]{4}~\d+")
    return "(?:" + "|".join(sorted(forms, key=len, reverse=True)) + ")"


# The name ends here: "Ada" isn't found in "Adam", "Ada-2" or "Ada.old", but is before a quote, a comma or a full stop.
_NAME_ENDS = r"(?![\w-]|\.\w)"


def redact(text: str, home: str, user: str) -> str:
    """`text` with the home folder as "~" and the user name, wherever it is a folder in a path, as "<user>": with
    either slash, doubled backslashes (as Python quotes a path), any case and Windows' short names."""
    folders = [part for part in re.split(r"[\\/]+", home) if part]
    if folders:
        root = r"[\\/]+" if home[0] in "\\/" else r"(?<![\w])"
        above = "".join(re.escape(part) + r"[\\/]+" for part in folders[:-1])
        text = re.sub(root + above + _spellings(folders[-1]) + _NAME_ENDS, "~", text, flags=re.IGNORECASE)
    # A home folder can have another name than its user (a renamed account, "Ada.PC"): both go.
    for name in {user, folders[-1] if folders else ""} - {""}:
        text = re.sub(r"(?<=[\\/])" + _spellings(name) + _NAME_ENDS, "<user>", text, flags=re.IGNORECASE)
    return text


def report_text(facts: Mapping[str, Any], problems: list[str], home: str, user: str) -> str:
    """The report: one "Name: value" line per fact (None shows as "unknown"), then the log's problems."""
    lines = ["Divine Pulse problem report", ""]
    lines += [f"{name}: {'unknown' if value is None else value}" for name, value in facts.items()]
    lines += ["", f"Recent warnings and errors from tracker.log ({len(problems)}):"]
    lines += problems or ["(none)"]
    return redact("\n".join(lines), home, user) + "\n"
