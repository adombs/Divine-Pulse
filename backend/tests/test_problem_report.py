from pathlib import Path

from fastapi.testclient import TestClient

from app.application.problem_report import MAX_LOG_LINES, problem_lines, redact, report_text
from app.main import create_app


def test_only_warnings_and_errors_with_their_tracebacks():
    log = [
        "2026-12-18 14:23:49,659 INFO uvicorn.error: Started server process [5312]",
        "2026-12-18 14:23:50,001 WARNING app.polling: The game isn't running",
        "2026-12-18 14:23:51,002 ERROR app.api: Couldn't save the run",
        "Traceback (most recent call last):",
        '  File "C:\\Users\\Ada\\app.py", line 3, in save',
        "OSError: disk full",
        "2026-12-18 14:23:52,003 INFO app: Back to normal",
        "an unrelated line",
    ]
    assert problem_lines(log) == log[1:6]
    assert problem_lines([]) == []


def test_the_newest_lines_are_kept():
    log = [f"2026-12-18 14:00:{i % 60:02d},000 ERROR app: problem {i}" for i in range(MAX_LOG_LINES + 10)]
    kept = problem_lines(log)
    assert len(kept) == MAX_LOG_LINES
    assert kept[-1].endswith(f"problem {MAX_LOG_LINES + 9}")
    assert problem_lines(log, limit=0) == []


def test_home_folders_and_user_names_are_taken_out():
    windows = "Saves in C:\\Users\\Ada\\AppData\\Roaming\\eden and c:/users/ada/Documents/dump"
    assert redact(windows, "C:\\Users\\Ada", "Ada") == "Saves in ~\\AppData\\Roaming\\eden and ~/Documents/dump"
    assert (
        redact("Found /Users/ada/Library/Application Support/Astris", "/Users/ada", "ada")
        == "Found ~/Library/Application Support/Astris"
    )
    assert redact("Flatpak at /home/ada/.var/app/dev.eden", "/home/ada", "ada") == "Flatpak at ~/.var/app/dev.eden"
    # The user name in another path (another drive, a mounted home) is a folder, so it goes too; inside a word it stays.
    assert redact("D:\\Games\\ada\\fe3h and Adamant", "C:\\Users\\Ada", "ada") == "D:\\Games\\<user>\\fe3h and Adamant"
    # Nothing known: nothing changes.
    assert redact("C:\\Users\\Ada", "", "") == "C:\\Users\\Ada"


def test_every_way_a_path_is_written_is_taken_out():
    home, user = "C:\\Users\\Ada Lovelace", "Ada Lovelace"
    for path in (
        "C:\\Users\\Ada Lovelace\\dump", "c:/users/ada lovelace/dump", "C:\\\\Users\\\\Ada Lovelace\\\\dump",
        "C:\\Users\\ADALOV~1\\dump", "C:/Users/adalov~2/dump", "C:\\Users\\AD3F2A~1\\dump", "file:///C:/Users/Ada%20Lovelace/dump",
    ):
        out = redact(f"No such file: '{path}'", home, user).lower()
        assert "ada" not in out and "ad3f" not in out and "~" in out and "dump" in out, path
    # The folder itself, before a quote or the end of a sentence.
    assert redact("in 'C:\\Users\\Ada'. Or C:\\Users\\Ada.", "C:\\Users\\Ada", "Ada") == "in '~'. Or ~."
    assert redact("'D:\\\\Backup\\\\ada'", "C:\\Users\\Ada", "ada") == "'D:\\\\Backup\\\\<user>'"
    # Another account whose name starts the same isn't half hidden.
    assert redact("C:\\Users\\Adam\\dump", "C:\\Users\\Ada", "Ada") == "C:\\Users\\Adam\\dump"
    # A home folder named after an older account name.
    assert redact("E:\\Users\\Ada.PC\\x and C:\\Users\\ada.pc", "C:\\Users\\Ada.PC", "Countess") == "E:\\Users\\<user>\\x and ~"


def test_the_report_lists_facts_then_problems():
    text = report_text({"Version": "1.6.0", "Tracker": None}, [], "/home/ada", "ada")
    assert text.splitlines()[:4] == ["Divine Pulse problem report", "", "Version: 1.6.0", "Tracker: unknown"]
    assert text.endswith("Recent warnings and errors from tracker.log (0):\n(none)\n")


def test_the_report_through_the_api(tmp_path):
    home = str(Path.home())
    (tmp_path / "tracker.log").write_text(
        f"2026-12-18 14:23:50,001 WARNING app.saves: No save folder in {home}\\AppData\\Roaming\\eden\n"
        "2026-12-18 14:23:51,002 INFO app: fine\n",
        encoding="utf-8",
    )
    with TestClient(create_app(tmp_path, background=False)) as client:
        text = client.get("/api/report").json()["text"]
    assert "Divine Pulse problem report" in text
    assert "Game files: not imported" in text
    assert "Active run: no" in text
    assert "No save folder in ~\\AppData\\Roaming\\eden" in text
    assert home not in text
    assert "INFO" not in text


def test_an_error_raised_while_handling_another_is_kept_whole():
    log = [
        "2026-12-18 14:23:51,002 ERROR app.api: Couldn't save the run",
        "Traceback (most recent call last):",
        "KeyError: 'x'",
        "",
        "During handling of the above exception, another exception occurred:",
        "",
        "Traceback (most recent call last):",
        "OSError: disk full",
        "2026-12-18 14:23:52,003 INFO app: Back to normal",
        "under a line that isn't a problem",
    ]
    assert problem_lines(log) == [line for line in log[:8] if line]


def test_a_quoted_path_hides_the_home_folder_too():
    home = "C:\\Users\\Jane Doe"
    quoted = repr(home + "\\AppData\\x.json")  # as Python writes it in an error: doubled backslashes
    assert "\\\\" in quoted
    assert redact(f"[Errno 2] No such file: {quoted}", home, "jdoe") == "[Errno 2] No such file: '~\\\\AppData\\\\x.json'"
    assert redact(f"Can't open {home!r}", home, "jdoe") == "Can't open '~'"
    # The user's folder elsewhere, at the end of a quoted path or before a colon.
    assert redact("'D:\\\\jdoe' and /mnt/jdoe: denied", home, "jdoe") == "'D:\\\\<user>' and /mnt/<user>: denied"
    # Another folder that only starts the same isn't the home folder.
    assert redact("/home/adam/x", "/home/ada", "ada") == "/home/adam/x"
