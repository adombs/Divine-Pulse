"""The NSP unpacker's refusals and messages (no game data or keys): what Extractor.run quotes from NSTool when it
fails, and never key material; extract's checks before anything runs; parse_cnmt, tree_files and FileProgress on
malformed input. Whole extractions are in test_nsp_extractor.py.
"""

from __future__ import annotations

from pathlib import Path
import struct
import threading

import pytest

from app.infrastructure import nsp_extractor
from app.infrastructure.nsp_extractor import Extractor, FileProgress, parse_cnmt, tree_files

KEYISH = "0123456789abcdef0123456789abcdef"  # 32 hex digits, the length of a key or a content ID


class FakeProcess:
    """subprocess.Popen as run() uses it: writes its output to the capture file, then exits with code."""

    def __init__(self, output: str, code: int, running_polls: int):
        self.output, self.code, self.running_polls = output, code, running_polls
        self.returncode = None
        self.terminated = self.killed = False

    def poll(self):
        if self.running_polls and not self.terminated:
            self.running_polls -= 1
            return None
        self.returncode = self.code if not self.terminated else -15
        return self.returncode

    def terminate(self):
        self.terminated = True

    def wait(self, timeout=None):
        self.returncode = -15 if self.terminated else self.code
        return self.returncode

    def kill(self):
        self.killed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture
def nstool(monkeypatch):
    """Replace NSTool: nstool(output, code) sets what the next run prints and returns; .commands records each call."""

    class Tool:
        def __init__(self):
            self.output, self.code, self.running_polls = "", 0, 0
            self.commands: list[list[str]] = []
            self.processes: list[FakeProcess] = []

        def __call__(self, output: str = "", code: int = 0, running_polls: int = 0):
            self.output, self.code, self.running_polls = output, code, running_polls
            return self

        def popen(self, command, stdout, stderr, creationflags, env):
            self.commands.append(command)
            stdout.write(self.output.encode("utf-8"))
            process = FakeProcess(self.output, self.code, self.running_polls)
            self.processes.append(process)
            return process

    tool = Tool()
    monkeypatch.setattr(nsp_extractor.subprocess, "Popen", tool.popen)
    return tool


def extractor(tmp_path: Path, cancelled: threading.Event | None = None) -> Extractor:
    tool, keys = tmp_path / "nstool.exe", tmp_path / "prod.keys"
    tool.touch()
    keys.touch()
    return Extractor(tool, keys, tmp_path / "out", lambda _: None, cancelled or threading.Event())


def failure(runner: Extractor, *, partition: bool = False) -> str:
    with pytest.raises(RuntimeError) as raised:
        runner.run(["-x", "/1", "romfs"], Path("game.nca"), partition=partition)
    return str(raised.value)


# --- Extractor.run ---------------------------------------------------------------------------------------------------


def test_run_passes_keys_tickets_and_arguments_without_a_shell(tmp_path, nstool):
    runner = extractor(tmp_path)
    runner.tickets = [tmp_path / "a.tik", tmp_path / "b.tik"]
    nstool("[INFO] done\n")
    assert runner.run(["--fstree"], tmp_path / "game.nsp") == "[INFO] done\n"
    assert nstool.commands == [[
        str(runner.tool), "-k", str(runner.keys), "--tik", str(tmp_path / "a.tik"), "--tik", str(tmp_path / "b.tik"),
        "--fstree", str(tmp_path / "game.nsp"),
    ]]  # fmt: skip


def test_a_failure_quotes_the_last_error_lines_but_never_key_like_ones(tmp_path, nstool):
    lines = [
        "[INFO] Reading NCA header",
        f"[INFO] Key area {KEYISH}",
        *(f"[ERROR] step {n} failed" for n in range(8)),
        f"[ERROR] Bad key {KEYISH} for title",
        f"[WARNING] Rights ID {KEYISH.upper()} has no ticket",
        "[WARNING] NCA Partition 1 not readable.",
    ]
    nstool("\n".join(lines) + "\n", code=1)
    message = failure(extractor(tmp_path))
    head, *quoted = message.splitlines()
    assert head == "NSTool failed on game.nca (exit 1)."
    # The last six quotable lines; the ones with 32+ hex digits are left out wherever they fall.
    assert quoted == [*(f"[ERROR] step {n} failed" for n in range(3, 8)), "[WARNING] NCA Partition 1 not readable."]
    assert KEYISH not in message.lower()


def test_a_failure_with_nothing_quotable_gives_the_general_hint(tmp_path, nstool):
    nstool(f"[INFO] Opening\nKey {KEYISH} error\n", code=2)
    assert failure(extractor(tmp_path)) == (
        "NSTool failed on game.nca (exit 2).\nCheck keys, tickets, source files, and free disk space."
    )


@pytest.mark.parametrize(
    "output",
    [
        "[ERROR] Could not open file\n",
        "something ERROR] in the middle\n",
        "Failed to extract virtual path /1/data\n",
        "Extract path was invalid\n",
    ],
)
def test_an_error_in_the_output_fails_even_with_exit_code_0(tmp_path, nstool, output):
    nstool(output, code=0)
    assert failure(extractor(tmp_path)).startswith("NSTool failed on game.nca (exit 0).")


def test_an_unreadable_partition_only_fails_a_partition_run(tmp_path, nstool):
    text = "[WARNING] NCA Partition 0 not readable.\n"
    nstool(text, code=0)
    assert extractor(tmp_path).run(["--fstree"], Path("meta.cnmt.nca")) == text  # not asked for a partition
    assert "not readable" in failure(extractor(tmp_path), partition=True)


def test_an_error_in_the_progress_callback_stops_nstool(tmp_path, nstool):
    nstool("", code=0, running_polls=3)

    def tick():
        raise OSError("disk gone")

    with pytest.raises(OSError, match="disk gone"):
        extractor(tmp_path).run(["-x", "out"], Path("game.nsp"), on_tick=tick)
    assert nstool.processes[0].terminated


def test_cancelling_while_nstool_runs_stops_it(tmp_path, nstool):
    cancelled = threading.Event()
    nstool("", code=0, running_polls=5)
    with pytest.raises(RuntimeError, match="^Cancelled. Partial output and working files were retained.$"):
        extractor(tmp_path, cancelled).run(["-x", "out"], Path("game.nsp"), on_tick=cancelled.set)
    assert nstool.processes[0].terminated


def test_a_cancelled_extractor_runs_nothing(tmp_path, nstool):
    cancelled = threading.Event()
    cancelled.set()
    with pytest.raises(RuntimeError, match="^Cancelled"):
        extractor(tmp_path, cancelled).run(["--fstree"], Path("game.nsp"))
    assert nstool.commands == []


# --- Extractor.extract's checks --------------------------------------------------------------------------------------


def test_extract_needs_an_nsp(tmp_path, nstool):
    with pytest.raises(ValueError, match="^Choose at least one NSP.$"):
        extractor(tmp_path).extract([])


@pytest.mark.parametrize("missing", ["tool", "keys", "nsp"])
def test_extract_names_a_missing_file(tmp_path, nstool, missing):
    runner = extractor(tmp_path)
    nsp = tmp_path / "game.nsp"
    nsp.touch()
    path = {"tool": runner.tool, "keys": runner.keys, "nsp": nsp}[missing]
    path.unlink()
    with pytest.raises(ValueError) as raised:
        runner.extract([nsp])
    assert str(raised.value) == f"File not found: {path}"
    assert nstool.commands == [] and not runner.output.exists()


def test_extract_refuses_compressed_nsz_files(tmp_path, nstool):
    runner = extractor(tmp_path)
    paths = [tmp_path / "game.nsp", tmp_path / "update.nsz"]
    for path in paths:
        path.touch()
    with pytest.raises(
        ValueError, match=r"^All inputs must be \.nsp files \(compressed \.nsz files are unsupported\)\.$"
    ):
        runner.extract(paths)
    assert nstool.commands == []


def test_extract_refuses_an_output_that_is_a_file(tmp_path, nstool):
    runner = extractor(tmp_path)
    nsp = tmp_path / "game.nsp"
    nsp.touch()
    runner.output.write_text("not a folder", encoding="utf-8")
    with pytest.raises(ValueError, match="^Choose a new or empty output folder"):
        runner.extract([nsp])
    assert runner.output.read_text(encoding="utf-8") == "not a folder"


def test_extract_accepts_an_upper_case_extension(tmp_path, nstool):
    """The extension check ignores case, so GAME.NSP gets as far as NSTool (which this fake makes fail)."""
    runner = extractor(tmp_path)
    nsp = tmp_path / "GAME.NSP"
    nsp.touch()
    nstool("[ERROR] stop here\n", code=1)
    with pytest.raises(RuntimeError, match="^NSTool failed on GAME.NSP"):
        runner.extract([nsp])


# --- parse_cnmt ------------------------------------------------------------------------------------------------------


def cnmt(
    tmp_path: Path, kind: int, contents: list[tuple[str, int]], *, extra: int = 16, count: int | None = None
) -> Path:
    blob = bytearray(32 + extra + 56 * len(contents))
    struct.pack_into("<QIB", blob, 0, 0x0100_0000_0000_1000 + kind, 3, kind)
    struct.pack_into("<HH", blob, 14, extra, len(contents) if count is None else count)
    if extra >= 8:
        struct.pack_into("<Q", blob, 32, 0x0100_0000_0000_1000)
    for n, (content_id, content_kind) in enumerate(contents):
        at = 32 + extra + 56 * n
        blob[at + 32 : at + 48] = bytes.fromhex(content_id)
        blob[at + 54], blob[at + 55] = content_kind, n
    path = tmp_path / f"title-{kind:x}.cnmt"
    path.write_bytes(bytes(blob))
    return path


def test_parse_cnmt_keeps_program_and_data_contents_only(tmp_path):
    ids = [f"{n:032x}" for n in range(1, 5)]
    ncas = {content_id: tmp_path / f"{content_id}.nca" for content_id in ids}
    # Program (1), data (2), control (3) and a meta (0) NCA: only the first two hold game files.
    title = parse_cnmt(cnmt(tmp_path, 0x80, [(ids[0], 1), (ids[1], 2), (ids[2], 3), (ids[3], 0)]), ncas)
    assert [(c.path.name, c.kind) for c in title.contents] == [(f"{ids[0]}.nca", 1), (f"{ids[1]}.nca", 2)]
    assert title.application_id == title.title_id and title.version == 3


def test_parse_cnmt_ignores_a_missing_nca_for_content_it_skips(tmp_path):
    control = f"{9:032x}"
    title = parse_cnmt(cnmt(tmp_path, 0x80, [(control, 3)]), {})
    assert title.contents == []


def test_parse_cnmt_reads_an_update_s_application_id(tmp_path):
    content = f"{1:032x}"
    title = parse_cnmt(cnmt(tmp_path, 0x81, [(content, 1)]), {content: tmp_path / "x.nca"})
    assert title.application_id == 0x0100_0000_0000_1000 != title.title_id


@pytest.mark.parametrize(
    ("make", "message"),
    [
        (lambda p: cnmt(p, 0x83, []), r"^Unsupported title metadata type 0x83 in title-83\.cnmt$"),
        (lambda p: cnmt(p, 0x80, [], count=2), r"^Truncated content list: title-80\.cnmt$"),
        (lambda p: cnmt(p, 0x81, [], extra=4), r"^Missing application ID: title-81\.cnmt$"),
        (lambda p: cnmt(p, 0x82, [], extra=0), r"^Missing application ID: title-82\.cnmt$"),
    ],
)
def test_parse_cnmt_refuses_malformed_metadata(tmp_path, make, message):
    with pytest.raises(ValueError, match=message):
        parse_cnmt(make(tmp_path), {})


# --- tree_files ------------------------------------------------------------------------------------------------------

TREE = """[INFO] Opening game.nca
 not/a/tree/line
[ContentArchive/Tree]
 romfs:/
  0/
   main
   sub/
    deeper/
     a.bin
    b.bin

  1/
   c.bin
[ContentArchive/Next]
  ignored.bin
"""


def test_tree_files_follow_the_indentation_in_order():
    paths = [Path("0/main"), Path("0/sub/deeper/a.bin"), Path("0/sub/b.bin"), Path("1/c.bin")]
    assert tree_files(TREE) == paths


@pytest.mark.parametrize(
    ("partition", "expected"), [(0, ["main", "sub/deeper/a.bin", "sub/b.bin"]), (1, ["c.bin"]), (2, [])]
)
def test_tree_files_within_one_partition(partition, expected):
    assert tree_files(TREE, partition) == [Path(p) for p in expected]


@pytest.mark.parametrize("name", ["..", ".", "a\\b.bin", "c:evil.bin"])
def test_tree_files_refuse_unsafe_names(name):
    with pytest.raises(ValueError, match="^NSTool returned an unsafe or unsupported file path.$"):
        tree_files(f"[PFS0/Tree]\n pfs:/\n  {name}\n")


def test_tree_files_refuse_an_unknown_root():
    with pytest.raises(ValueError, match="^NSTool returned an unsupported filesystem tree.$"):
        tree_files("[PFS0/Tree]\n pfs\n  a.bin\n")


@pytest.mark.parametrize("text", ["", "[INFO] nothing here\n", "[PFS0/Tree]\n\n"])
def test_tree_files_need_a_tree(text):
    with pytest.raises(ValueError, match="^NSTool did not return a readable filesystem tree.$"):
        tree_files(text)


# --- FileProgress ----------------------------------------------------------------------------------------------------


def test_file_progress_counts_a_file_done_once_the_next_one_starts(tmp_path):
    reports = []
    files = [Path("a.bin"), Path("sub/b.bin"), Path("c.bin")]
    progress = FileProgress(tmp_path, files, "RomFS - game", reports.append)

    progress.poll()
    (tmp_path / "a.bin").write_bytes(b"12345")
    progress.poll()
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub/b.bin").write_bytes(b"123")
    progress.poll()
    assert [(r["completed"], r["current"], r["current_bytes"]) for r in reports] == [
        (0, "a.bin", 0),  # nothing written yet
        (0, "a.bin", 5),  # a.bin is being written
        (1, str(Path("sub/b.bin")), 3),  # b.bin started, so a.bin is done
    ]
    assert {r["stage"] for r in reports} == {"RomFS - game"} and {r["total"] for r in reports} == {3}

    with pytest.raises(RuntimeError, match="^Incomplete extraction in .*Expected files are missing.$"):
        progress.finish()
    (tmp_path / "c.bin").write_bytes(b"")
    progress.finish()
    assert reports[-1] == {"stage": "RomFS - game", "completed": 3, "total": 3, "current": "", "current_bytes": 0}


def test_file_progress_with_no_files_never_finishes(tmp_path):
    reports = []
    progress = FileProgress(tmp_path, [], "ExeFS - game", reports.append)
    progress.poll()
    assert reports == [{"stage": "ExeFS - game", "completed": 0, "total": 0, "current": "", "current_bytes": 0}]
    with pytest.raises(RuntimeError, match="^Incomplete extraction"):
        progress.finish()
