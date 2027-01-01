"""Locate the 3DS's memory in Citra and its forks (Azahar, Lime3DS, Mandarine, Borked3DS).

Citra keeps the 3DS's main memory (FCRAM) as one block of its own: 256 MiB, the New 3DS's size, whichever console it
emulates. It is an ordinary allocation, so the region holding it is a little larger and the block starts a few bytes
in (seen on Lime3DS 2118.2, Windows: a 0x10001000-byte region with the block at +0x40).

A game's own addresses for its heap ("linear" memory) are one offset into the block. The game says which of the
3DS's two ranges it uses by the pointers it keeps there: 0x14000000 for games built for early system versions (Fire
Emblem Awakening), 0x30000000 for later ones.
"""

from __future__ import annotations

from collections.abc import Iterator

from ..system.memory import ProcessMemory

FCRAM_SIZE = 0x10000000
# How much larger than FCRAM its region may be: the allocator's own header and rounding.
SLACK = 0x200000
# Where the block starts within its region: at the start (a mapping of its own), or after an allocator's header.
STARTS = (0x40, 0x0, 0x10, 0x20, 0x30, 0x80, 0x1000)
# The start of the linear memory a game built for an early system version sees.
OLD_LINEAR = 0x14000000


def fcram_regions(process: ProcessMemory) -> list[tuple[int, int]]:
    """(start, end) of the stretches of memory that can hold FCRAM, the ones closest to its size first. Regions back
    to back count as one stretch: an OS may list one allocation in parts."""
    stretches: list[list[int]] = []
    for region in process.regions():
        if region.writable is False:
            continue
        end = region.base + region.size
        if stretches and stretches[-1][1] == region.base:
            stretches[-1][1] = end
        else:
            stretches.append([region.base, end])
    # A region of about the right size on its own, even when others are right beside it.
    fitting = [r for r in process.regions() if r.writable is not False and FCRAM_SIZE <= r.size <= FCRAM_SIZE + SLACK]
    alone = [(r.base, r.base + r.size) for r in sorted(fitting, key=lambda r: r.size)]
    joined = [(a, b) for a, b in stretches if b - a >= FCRAM_SIZE and (a, b) not in alone]
    return alone + sorted(joined, key=lambda s: s[1] - s[0])


class Fcram:
    """The 3DS's main memory in one emulator process, read by the game's own (linear) addresses."""

    def __init__(self, process: ProcessMemory, host: int, linear: int = OLD_LINEAR) -> None:
        self.process, self.host, self.linear = process, host, linear

    def holds(self, address: int, size: int = 1) -> bool:
        return self.linear <= address and address + size <= self.linear + FCRAM_SIZE

    def read(self, address: int, size: int) -> bytes | None:
        if not self.holds(address, size):
            return None
        return self.process.read(self.host + address - self.linear, size)

    def chunks(self, size: int, overlap: int) -> Iterator[tuple[int, bytes]]:
        """(address, bytes) of the whole memory in pieces that overlap, for a search. Unreadable pieces are left out."""
        for offset in range(0, FCRAM_SIZE, size):
            data = self.process.read(self.host + offset, min(size + overlap, FCRAM_SIZE - offset))
            if data is not None:
                yield self.linear + offset, data
