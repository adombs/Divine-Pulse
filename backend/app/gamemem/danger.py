"""The game's own danger zones: whether its Danger Area is on, and which enemies the player has marked
(docs/game-memory.md, "Danger zones").

On the battle map the player can show every enemy's range at once (the Danger Area, ZR: the game shades it purple) and
mark single enemies with A (their ranges in red, kept when the cursor moves on). Divine Pulse doesn't decide either:
it shows what the game shows. Both live in the game's global data:

- `danger_area` (battle.BattleFields): u8, 1 while the Danger Area is on.
- `danger_marks`: the marked enemies, a linked list in a pool of 100 nodes. The header is the Switch address of the
  first node of the pool (+0x00), of the list's first and last nodes (+0x08, +0x10), the pool's size (u32 +0x18) and
  the number of marks (u32 +0x1C). The nodes follow (+0x20), 0x20 bytes each: the marked unit's record (a Switch
  address, +0x00; 0 once unmarked), the next node (+0x08, 0 at the end) and the one before (+0x10).

Seen live (FE3H 1.2.0 on Eden, an auxiliary battle in the Kingdom): marking a Rogue added a node with its record,
marking a second added another after it, and unmarking the first left only the second, with the list starting there.
"""

from __future__ import annotations

import struct

HEADER = 0x20
NODE = 0x20
NODES = 100
WINDOW = HEADER + NODES * NODE  # bytes to read from `danger_marks`


def marked_records(window: bytes) -> list[int]:
    """The Switch addresses of the marked units' records, in the order they were marked. `window`: WINDOW bytes
    read from `danger_marks`. Empty if nothing is marked or the list doesn't make sense (being changed as it was
    read)."""
    if len(window) < WINDOW:
        return []
    pool, first = struct.unpack_from("<QQ", window, 0)
    size, count = struct.unpack_from("<II", window, 0x18)
    if not count or count > NODES or size > NODES:
        return []
    out: list[int] = []
    seen: set[int] = set()
    address = first
    while address and len(seen) < count and address not in seen:
        seen.add(address)
        at = address - pool
        if at < 0 or at % NODE or at >= NODES * NODE:
            return []
        record, address = struct.unpack_from("<QQ", window, HEADER + at)
        if record:
            out.append(record)
    return out
