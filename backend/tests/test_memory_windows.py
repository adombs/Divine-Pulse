"""The Windows memory reader (system/memory_windows.py): finding, opening, listing and reading a real process.

It reads only this test's own process and a child it starts, so it needs nothing but Windows. A stand-in kernel32
covers what a real process can't be made to do on demand: a refused open, odd regions, a walk that doesn't advance.
"""

import ctypes
import os
import subprocess
import sys

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="needs Windows")

MARKER = b"DIVINE-PULSE-TEST-MARKER"


def test_this_process_is_found_by_name_with_its_full_path():
    from app.system.memory_windows import find_processes, process_paths

    name = os.path.basename(sys.executable).lower()
    assert (os.getpid(), name) in find_processes({name})
    assert find_processes({"no-such-program.exe"}) == []
    paths = [os.path.normcase(os.path.realpath(p)) for p in process_paths({name})]
    assert os.path.normcase(os.path.realpath(sys.executable)) in paths


def test_its_own_memory_is_read_listed_and_searched():
    from app.system.memory import search
    from app.system.memory_windows import Process

    buffer = ctypes.create_string_buffer(MARKER + b"\0" * 8)
    address = ctypes.addressof(buffer)
    process = Process(os.getpid())
    try:
        assert process.read(address, len(MARKER)) == MARKER
        assert process.read(0, 16) is None  # the first page is never mapped
        region = next(r for r in process.regions() if r.base <= address < r.base + r.size)
        assert region.writable
        assert address in search(process, region.base, region.size, MARKER)
        assert process.alive()
    finally:
        process.close()
    assert not process.alive()
    process.close()  # closing twice is fine


def test_a_child_that_has_exited_is_not_alive():
    from app.system.memory_windows import Process

    child = subprocess.Popen([sys.executable, "-c", "import sys; sys.stdin.read()"], stdin=subprocess.PIPE)
    try:
        process = Process(child.pid)
        try:
            assert process.alive()
            child.stdin.close()
            child.wait(timeout=30)
            assert not process.alive()
        finally:
            process.close()
    finally:
        if child.poll() is None:
            child.kill()
            child.wait()


def test_a_process_that_cant_be_opened_is_an_error_but_not_access_denied():
    from app.system.memory import AccessDenied
    from app.system.memory_windows import Process

    with pytest.raises(OSError) as raised:
        Process(0)  # the idle process: never opened, and not for lack of rights
    assert not isinstance(raised.value, AccessDenied)


class FakeKernel32:
    """Just enough of kernel32 for `Process`: an open that succeeds or is refused, and a list of regions to walk."""

    def __init__(self, regions=(), handle=1):
        self.regions = list(regions)
        self.handle = handle
        self.closed = []

    def OpenProcess(self, _access, _inherit, _pid):
        return self.handle

    def CloseHandle(self, handle):
        self.closed.append(handle)

    def VirtualQueryEx(self, _handle, address, mbi_ref, _size):
        # The first region at or above `address`, as Windows answers; the stand-in walk also answers a region that
        # starts below `address` when told to, to check the reader stops instead of looping.
        for region in self.regions:
            if region["base"] + region["size"] > address or region.get("stuck"):
                mbi = mbi_ref._obj
                mbi.BaseAddress, mbi.RegionSize = region["base"], region["size"]
                mbi.State, mbi.Protect, mbi.Type = region["state"], region["protect"], region["type"]
                if region.get("stuck"):
                    region["stuck"] -= 1
                return ctypes.sizeof(mbi)
        return 0


def fake_process(monkeypatch, kernel32):
    from app.system import memory_windows

    monkeypatch.setattr(memory_windows, "_kernel32", lambda: kernel32)
    return memory_windows.Process(1234)


def region(base, size, state=0x1000, protect=0x04, type_=0x20000, **extra):
    return {"base": base, "size": size, "state": state, "protect": protect, "type": type_, **extra}


def test_a_refused_open_is_access_denied(monkeypatch):
    from app.system import memory_windows
    from app.system.memory import AccessDenied

    monkeypatch.setattr(memory_windows.ctypes, "get_last_error", lambda: memory_windows.ERROR_ACCESS_DENIED)
    with pytest.raises(AccessDenied):
        fake_process(monkeypatch, FakeKernel32(handle=0))


def test_regions_keep_committed_readable_memory_and_its_flags(monkeypatch):
    from app.system.memory_windows import MEM_COMMIT, MEM_MAPPED, PAGE_GUARD, PAGE_NOACCESS

    kernel32 = FakeKernel32([
        region(0x10000, 0x1000, protect=0x04),                        # read-write, private
        region(0x11000, 0x1000, state=0x2000),                        # reserved, not committed
        region(0x12000, 0x1000, protect=PAGE_NOACCESS),
        region(0x13000, 0x1000, protect=0x04 | PAGE_GUARD),           # a stack's guard page
        region(0x14000, 0x2000, protect=0x02, type_=MEM_MAPPED),      # read-only view of a file
        region(0x16000, 0x1000, protect=0, state=MEM_COMMIT),         # no protection reported
        region(0x17000, 0x1000, protect=0x40, type_=MEM_MAPPED),      # execute-read-write, mapped
    ])
    process = fake_process(monkeypatch, kernel32)
    got = [(r.base, r.size, r.mapped, r.writable) for r in process.regions()]
    assert got == [
        (0x10000, 0x1000, False, True),
        (0x14000, 0x2000, True, False),
        (0x17000, 0x1000, True, True),
    ]
    process.close()
    assert kernel32.closed == [1]


def test_the_region_walk_stops_when_the_address_does_not_advance(monkeypatch):
    kernel32 = FakeKernel32([region(0x10000, 0x1000), region(0x8000, 0x1000, stuck=5)])
    process = fake_process(monkeypatch, kernel32)
    got = [r.base for r in process.regions()]
    assert got == [0x10000, 0x8000]  # the second answer goes backwards: listed once, then the walk ends
