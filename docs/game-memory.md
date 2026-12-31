# Game memory map (FE3H 1.2.0 on Eden)

What the tracker knows about where Fire Emblem: Three Houses keeps its state in the emulator's memory, and how each
value was confirmed. The code is the source of truth for offsets (each constant has a comment with the evidence);
this page collects them in one place, adds what was learned but not used yet, and lists what was looked for and not
found, so later work doesn't repeat it.

Conventions: offsets are hex. "Seen live" means checked against the running game. u8/u16/u32/u64 are little-endian.

## Getting at the game

| What | Where | Code |
| --- | --- | --- |
| Process | `eden.exe`, read-only (`ReadProcessMemory`) | `system/memory.py`, `gamemem/emulators.py` |
| Switch memory | Eden "fastmem": Switch address `a` is at host `arena + a`, in mapped views. A 4 GiB block of physical RAM is a second view of the same memory; skip it when scanning. | `Fastmem` in `gamemem/emulators.py` |
| Arena (Switch address 0) | Found from the battle history's self-pointer (`history.SELF_AT` → `SELF_TARGET`), else just after the 4 GiB block. Seen: `0x247f4000000`. | `GameMemory._find_arena` |
| Main program | Starts with `00000000 08000000 "MOD0"`; not at a fixed address (Switch `0x80004000` one session, `0x8077B000` another). Version is matched by GNU build-id at main + `0x19E3840`. | `_find_main`, `VERSIONS` in `gamemem/fe3h.py` |
| Global data | main + `0x19E4000` to main + `0x1BCC000` (`.data`/`.bss`). Offsets below marked "globals" are from main + `0x19E4000`. | `GameMemory.GLOBALS` |

On Linux (from Eden's `host_memory.cpp`; checked against test programs that map memory the same way, not yet seen live
with the game):

| What | Where | Code |
| --- | --- | --- |
| Process | `eden` or `eden-cli`, by executable, argument or process name (an AppImage's loader hides the executable) | `system/memory_linux.py` |
| Switch memory | One memfd, `HostMemory`: mapped whole (the 4 GiB or larger block, skipped) and as shared views at `arena + a`. Read through `/proc/<pid>/fd`, read-only: that isn't limited by `ptrace_scope`, as `process_vm_readv` is. | `memory_linux.Process` |
| Main program | As on Windows; searched for in the views too, as Linux may list a module's view together with the one before it. | `Fastmem.main_candidates` |

### Ryujinx's family (Astris on macOS, Ryubing, Ryujinx)

| What | Where | Code |
| --- | --- | --- |
| Process | `Astris` (macOS), `Ryujinx.exe` / `Ryujinx` (Ryubing, Ryujinx). On macOS through a helper signed with the debugger entitlement (`system/macos/dp_memreader.c`); the emulator must allow debugging (`get-task-allow`, as Astris 1.0.32 does). | `system/memory_macos.py`, `gamemem/ryujinx.py` |
| On Linux | The RAM block is one mapping of an unlinked `/dev/shm/Ryujinx-*` file in the Host memory manager modes (the default), read through `/proc/<pid>/fd` as Eden's. In Software mode it is private memory, readable only where `ptrace_scope` is 0. (From Ryubing's `MemoryManagementUnix.cs` and test programs, not yet seen live with the game.) | `system/memory_linux.py` |
| Switch memory | No single arena. The emulated RAM is one block (4 GiB, or 6/8/12 with expanded DRAM): physical address `pa` at `ram + pa`. Seen on Astris 1.0.32 (Hypervisor): `ram` = `0x7000000000`, listed by macOS as 128 MiB regions whose share mode varies (copy-on-write where untouched). | `GuestRam` |
| Main program | Searched for in the largest stretch of writable memory first (page-aligned `MOD0` header, then the build-id). Not at a region start: seen at `ram + 0x34004000` for virtual `0x8004000`. Physically contiguous, so the roster and globals are read at the same offsets as on Eden. | `GuestRam.main_candidates` |
| Battle copies | Searched for in the RAM block, as on Eden. | `GuestRam.heap_regions` |
| Battle history | Virtual addresses (seen: `0x21_4510_1FD0`). The self-pointer (`SELF_AT`) gives the main program's offset only. Each 2 MiB block of virtual addresses has its own offset into the RAM (virtual and physical agree below 2 MiB): found by trying every 2 MiB-aligned place an entry could be, then kept while the game runs. Seen: the whole history in one block. | `GuestRam.locate`, `GameMemory._switch_host` |

## Roster (main + `0x1B127E4`)

60 slots of `0x24C` bytes, one per character the save knows. Empty slot: character `0xFFFF`. During a battle the game
works on copies of the deployed units (the battle pool, below) and writes them back when the battle ends.

| Offset | Type | Meaning |
| --- | --- | --- |
| `0x00` | 6 × (u16 item, u16 uses) | Inventory; `0xFFFF` = empty. Items 600-649 are equipment (the accessory). |
| `0x18` | u16 | Battalion owner (character ID; `0xFFFF` = none) |
| `0x1A` / `0x1C` | u16 / u16 | Battalion cumulative exp / endurance left |
| `0x1E` / `0x1F` | u8 / u8 | Battalion ID (200 = none) / gambit ID |
| `0x24` | u16 | Character ID (0 Byleth M, 1 Byleth F, 2 Edelgard, 3 Dimitri, 4 Claude … 35 Jeralt … 1040+ DLC) |
| `0x26` / `0x28` | u16 / u16 | Lifetime "Battles" (fights) / "Victories" (units defeated) |
| `0x2E` | u16 | Equipped: 1 = top inventory weapon, `EQUIPPED_SPELL` + spell ID, `0xFFFF` = nothing |
| `0x32` | 11 × u16 | Weapon/skill exp (`gamemem/skills.py`) |
| `0x4A` / `0x4B` | u8 / u8 | Level / class ID (`data/classes.json`) |
| `0x4C` | u8 | Max HP (raw, before class boosts) |
| `0x4E` | 9 × u8 | Str, Mag, Dex, Spd, Lck, Def, Res, Mv, Cha (raw) |
| `0x57` | 10 bytes | Learned combat arts (bitset, IDs 0-79) |
| `0x61` | 30 bytes | Learned abilities (bitset, IDs 0-239; skill-rank abilities keep only the highest level) |
| `0x7F` | 5 × u8 | Equipped abilities (`0xFF` = empty) |
| `0x84` | 3 × u8 | Equipped combat arts (80+ = empty) |
| `0x88` | 11 × u8 | Skill ranks (`gamemem/skills.py`) |
| `0x94` / `0xA0` | 12 × u8 / 12 × u8 | Spell uses left / spell IDs (38 = empty) |
| `0xAC` | u32 | Flags: bit 0 available, bit 1 joined (both = in the army), bit 3 dead (seen live: set after a fall in a Classic battle, the army bits stay set) |
| `0xBC` | u16 | Battle counter (the roster counts a battle when it starts; the battle copy doesn't) |
| `0x112` | u16 per class | Progress toward each class's mastery |
| `0x1E7` | 100 × u8 | Class mastered (1) per class ID |

Not in the slot: Byleth's birthday, any sprite or portrait ID.

## The player block (right after the roster: main + `0x1B127E4` + 60 × `0x24C`)

| Offset | Type | Meaning |
| --- | --- | --- |
| `0x00` | text, up to `0x29` | Byleth's name as the player typed it, as `"\x1bN0<name>\x1bN1"` |
| `0x29` | u8 | Byleth's birth month, **0 = January**. Seen live: a save born on 3/5 held 2. |
| `0x2A` | u8 | Byleth's birth day (1-31). Seen live: 5. |
| `0x2B` | u16 | `0xFFFF` (unknown) |
| `0x3C` | u32 | 9 (unknown) |
| `0x40` | u32 | `0x19DF0` (unknown) |

The same block (name, then `02 05 ff ff`) also appears in the heap, apparently copies of the save. The tracker reads
the first `0x40` bytes with the roster (`PLAYER_NAME_SIZE`); `decode_player_name` and `decode_player_birthday` in
`gamemem/fe3h.py` decode it.

How the birthday was found: no `03 05` or `05 03` byte pair sits near the roster, in Byleth's slot or anywhere in the
globals, but the bytes right after the name are `02 05`. The month-first order matches the game's character table,
whose birthdays are a 1-based month then the day (Edelgard: 6, 22). Here the month is 0-based. If a save ever reads
wrong, the other reading (day − 1 first, then month) would give 5/3; confirm with a Byleth born on a day above 12.

## The save file, and what it says about memory

A save slot (`slot00` to `slot24`, `auto`) is 154,412 bytes, not encrypted or compressed. The roster starts at `0x650`
and the player block at `0x9020`, exactly as far apart as in memory (60 × `0x24C`), so this part of a save is a copy of
memory: save offset `s` should be main + `0x1B12194` + `s`. **That is worked out from those two places only. Nothing
below has been read from the running game yet**; check each address there before code relies on it.

Found on 2026-12-23 by comparing copies of 43 different saves (three Golden Deer runs, chapters 1 to 4, one Part II
save and the two Cindered Shadows saves). Saves are a good place to look for a field first: many moments of a run side
by side, without the game open.

### Support points

| Save | Memory (to check) | Type | Meaning |
| --- | --- | --- | --- |
| `0x24265` | main + `0x1B363F9` | 270 × u16, not aligned | Support points, one per row of `fixed_persondata.bin` section 10, **in the table's own order** (row 0 is Byleth and Edelgard). The last row is unused |

- **The rank follows from the points.** C needs 100, B 300, A 600. On a threshold exactly, the pair's conversation is
  waiting; once it has been seen the points are above it (they go to 101 and 301), and the rank is reached. No pair was
  above 600, and pairs that stop at B stop at 301.
- **The imported `data/supports.json` can't be used as the index.** `supports()` in `gamefiles/extract/data.py` leaves
  out unused rows and sorts by character, so each pair's row number is lost. The importer has to keep it first.
- How it was checked: every pair without Byleth that has points is made of two units in that save's army, in every save
  but the Cindered Shadows ones, whose army is the story's own. Byleth also has points with other houses' people.

Which conversations have been seen is also kept as bits, C first, then C+, B, B+, A, A+, only for the ranks a pair has
(2 bits for a pair with C and B, 3 with A, 4 with one plus rank). Row 61 (Claude's first) starts at save `0x24509`, bit
6, and rows follow each other to row 240. There the C, B and A bits are set exactly when the points are above 100, 300
and 600 (471 set bits; the only exception is a pair the Cindered Shadows saves start at 101). So only the plus ranks need
these bits. Byleth's rows (from about `0x244EC`) are wider, 5 bits for a student, and aren't fully worked out; nor are
the rows from 241 on (Jeritza and the Ashen Wolves).

### Calendar and professor level

| Save | Type | Meaning | How sure |
| --- | --- | --- | --- |
| `0x250B5` | u32 | Gold | Likely: rises and falls between saves; not compared with the screen |
| `0x250B9` | u32 | A counter that only grew: 0, 900, 2700, 2800, 4700, 6300, 13900 | Likely renown; not compared with the screen |
| `0x250BF` | u16 | **Professor experience** | Its level gives the activity points at `0x250D5` (below) |
| `0x250D3` | u8 | Day of the month | The same as the day in `system`, which the title screen's list of saves is made from |
| `0x250D4` | u8 | Month, **1 = April** | 1 to 4 in chapters 1 to 4, and 9 (December) in the Part II save |
| `0x250D5` | u8 | Activity points a free day gives | Column 6 of the level table, in every save that has any |
| `0x250D6` | u8 | 1, and 2 in Part II | Likely the part |
| `0x250D7` | u8 | 0 to 3, never above the byte at `0x250D5` | Likely the activity points left |

The professor level isn't kept as a byte of its own: it follows from the experience. `fixed_lobby_activity.bin` section 12
has a row of 20 bytes for each of the ten levels (E, E+, D, D+, C, C+, B, B+, A, A+):

| Bytes | Meaning |
| --- | --- |
| `0x02` (u16) | Experience the level starts at: 0, 100, 1500, 3600, 6400, 10900, 16300, 24000, 32800, 44500 |
| `0x06` (u8) | Activity points for exploring: 3, 3, 4, 4, 5, 5, 6, 6, 7, 7 |

The level worked out this way gives the save's own activity points in 40 of the 43 saves. The other three have 0 there:
the two Cindered Shadows saves and one from before the first free day. The row names are the game's usual order of
levels, not read from the table: check one against the status screen. The other columns aren't known yet.

### Looking in the running game

Five minutes with a save loaded settles most of this: read main + `0x1B12194` + the offsets above, and compare one
pair's rank, the professor level and the date with the game's own screens; then see one waiting conversation and read its points again.

## Battle pool (heap)

One `0x330`-byte record per unit on the map, each `0x14` bytes after the marker `04 03 00 00 00 00 00 00 00`. The
player's deployed units come first. Each record starts with the roster slot layout (above) and continues with
battle-only fields. Found by scanning the heap for the marker when a battle starts (`_find_battle_copies`), then
re-read cheaply. Cleared when the battle ends (level 0).

| Offset | Type | Meaning |
| --- | --- | --- |
| `0xDE` | u8 | Current HP (`app/data/battle_fields.json`) |
| `0xD6` | u8 flags | `0x01` always set; `0x02` on the map (cleared when defeated or taken off by the story); `0x04` acted this phase; `0x08` only on Solon and the Death Knight in Remire (unknown); `0x10` breakable walls; `0x20` not on the map (reinforcements still to come, undeployed leaders, adjutants) |
| `0xE0` | u8 | Bit `0x80`: rattled (hit by an offensive gambit) |
| `0xF0` | u8 | Pool index (the history names units by it) |
| `0xF1` | u8 | **Team**: 0 yours, 1 enemy, 2 ally, 3 third army, 4 objects (breakable walls) |
| `0xF2` / `0xF3` | u8 / u8 | Map x / y |
| `0xE0` | 96 bits | Status effects, a bit per ID (`fixed_data.bin` section 10). Rattled is ID 7, Torch is ID 5 |
| `0xED` | u8 | Torch turns left (3 on the turn it is lit, then 2, 1). See "Fog of war" below |
| `0xF5` | u8 | Gambit uses left (battle copies only) |
| `0xF6` | u8 | **Order** (how the AI plays it): a row of the AI order table. See below |
| `0xF7` | 6 × u8 | The order's target: a unit (order 18) or tiles (order 11); `0xFF` = none |
| `0x100` | u8 | On an adjutant: the pool index of the unit it's attached to |
| `0x109` | u8 | Allegiance (an ID in `data/factions.json`: 0 Church, 1 Empire, 2 Kingdom, 3 Alliance, 9 Thieves…) |

Team 0 is not "in your roster". Seen live in the prologue (A Skirmish at Dawn): Byleth, Edelgard, Dimitri and Claude
are all team 0 and the game draws all four in your colour, but only Byleth has the in-army flags, because the house
leaders haven't joined yet. Jeralt is team 2 (ally), Kostas and his thieves team 1. `domain/battle.side_of` maps team
0 to "player" for these units.

The tracker logs any on-map team-0 record that is not an army/roster unit as a guest army unit of that battle
(`BattleUnitStats.guest`, `a:<key>` ids), by the rule alone: team 0 and not in the roster. Its key is the run unit's
whose `game_id` is the character, else the name's key, so its stats carry over if the character joins later or
leaves and comes back. Guests never create or change run units, the roster or deaths. Teams 1-4 are unchanged.

### How far a unit can move

The game's Mv is stat 7 of the function at main + `0xB0240` (unit, stat, in battle, with statuses), which the movement
range, the AI and the unit screens all call:

- 0 if its order doesn't move (main + `0x405180`: byte `+4` of the order's row is 0 or 2): orders **0, 3, 19, 20, 21, 23
  and 24**. The order table is DATA entry 14, section 0: 25 rows of `0x14` bytes. Order 1 advances, 2 waits until it
  can reach someone, 3 holds its tile, 5 is on your units, 11 goes to a tile, 18 goes for a unit.
- 0 with status 7 (Rattled), 15 or 78.
- Otherwise raw Mv + the class's boost (+ the mounted one, unless bit 5 of `0xAC` is set: dismounted) + abilities + the
  best and the worst Mv status (4: -5, 13: +5, 26: +1, 35: -1, 79: -3), from 0 to 19.

A unit's order starts as `+0x1F` of its 44-byte row in the map's starting units (DATA entries 83, 85, 87… for each
story map; `+0x00` character + 1, `+0x04` class + 1, `+0x19` / `+0x1A` x / y, `+0x1D` team) and scripts change it (the
map's next DATA entry; the interpreter is main + `0x5480C0`): command `0x1B8` (unit's row, order), `0x172` (order 1),
`0x17C` (order 11), `0x23A` (order 10) and `0x2B2` (order 18) with their targets. Kostas has 3 in The Red Canyon (entry
87; a script makes it 2 on Maddening) and 2 in the prologue (entry 83); Lonato, Miklan and Cornelia have 3. The Death
Knight has 3 in the Rite of Rebirth (entry 91) until a script makes it 1 (condition `0x168`, with him and 80: not
decoded; 2 from the start on Maddening), and 21 in entry 177 until one makes it 22 (condition `0x15E`, with him and
"anyone": taken as being in a fight).

Orders change as a phase begins too, not only when something happens: in a recording the enemy phase's history entry
came at 315.8 s, eight enemies' orders changed at 325.2 s (after the script's conversation) and the first enemy acted
at 327.3 s. Of the script events that make a holding enemy move, 107 are of type 2000 (they look checked after each
action), 32 of type 10000 (setting the battle up) and 24 of type 14000 (your phase's end).

Seen live (3 recordings of the Mock Battle): every unit's `0xF6` matched its row, orders 1, 11 and 18 moved, and 2
stayed put until the script changed it. Order 3 wasn't seen live.

### Fog of war: which tiles are lit

The game keeps both in its global data (see the table below): `0xDB511` is 1 while the battle's fog is up, and
`0xDEB20` holds the tiles your side can see then, 32 rows of a u32 each, bit x = tile x. The tracker reads them
(`gamemem/fog.py`, issue 209) and hides the enemy and third-army units on unlit tiles; with the flag at 0 it hides
nothing.

- **The grid** was checked in the Magdred Ambush (scenario 3, map 3, 25 × 20 tiles) on turn 2: it matched the lit area
  the game drew tile for tile, lighting a few tiles past the map's right edge too.
- **The flag** read 0 in two battles without fog (scenarios 64 and 82), 1 all through a recording of the Magdred
  Ambush (turns 1-2), and 0 again on turn 5, after the Gaspard Commander (character 405) fell: the guides say the fog
  clears then. The grid stayed as it was when the flag went to 0: by turn 5 it no longer fitted where anyone stood,
  so it can't be trusted on its own. The next byte, `0xDB512`, was 1 in the Magdred Ambush (fog up or not) and 0 in
  the other two: maybe "this map has fog". Not used.

How the game fills the grid, as seen on turn 2: the lit tiles are exactly the union of a diamond (Manhattan distance,
`|dx| + |dy| ≤ r`) around each of these units:

- **Every on-map unit of team 0 (yours) and team 2 (allies): r = 2.** The allies count: without the green unit at
  (19, 16), one lit tile is left unexplained. Enemies light nothing.
- **A unit with the Torch status (ID 5): r = 2 + (turns left + 2).** The turns left are `+0xED` of its record. Byleth,
  who lit a Torch this turn, read 3 and lit r = 7. Hilda (character 24), who lit one the turn before, read 2 and lit
  r = 6. No other byte of the record differs between the two Torch holders and the rest of the army. This matches the
  wiki's "+5 sight for 3 turns, 1 less each turn" (+5, +4, +3).

Checked: r = 1 or 3 for the others, or other Torch radii (6/6, 7/7, 8/6, 7/5), each leave 4 to 16 tiles wrong. The
fit with the rule above has 0 wrong of 500.

Torch is also a Faith spell (spell 32, range 1-2, "expand the range of sight based on Mag"), which can be cast on
another unit. Not seen live yet: whether it sets the same status and byte, and how Mag enters the radius (the grid
covers it either way). The Torch item is ID 239 in memory (the inventory's u16; the imported `items.json` numbers
items from 768 higher: 1007).

Dead ends on the way: which battles have fog isn't in `fixed_scenario.bin` section 0 (no byte or bit there is shared
by the fog battles, scenarios 3, 45, 52 and 56, and few others). A first search for the grid missed it: it looked for
a bit per tile only in the heap (2.2 of its 2.9 GiB, before running out of memory) and for a byte per tile in the
globals.

Enemies flagged `0x20` (not on the map) can sit on lit tiles: four did on that turn, at (13, 10), (15, 6), (14, 16)
and (20, 7), and the tracker didn't draw them. Whether the game shows them hasn't been checked; they look like the
ambush's reinforcements.

## Battle globals (offsets from main + `0x19E4000`)

| Offset | Type | Meaning |
| --- | --- | --- |
| `0xDB0C4` / `0xDB0C8` | i32 / i32 | Map cursor x / y |
| `0xDB510` | u8 | Divine Pulse charges |
| `0xDB511` | u8 | Fog of war up (1), else 0. See "Fog of war" above |
| `0xDD508` | 0x20 + 100 × 0x20 | The enemies marked with A: a list of nodes. See "Danger zones" below |
| `0xDEE12` | u8 | The Danger Area (ZR) on (1), else 0. See "Danger zones" below |
| `0xDEE00` | u8 | Turn (0 on the Divine Pulse screen) |
| `0xDEB20` | 32 × u32 | The tiles your side sees while the fog is up: bit x of row y |
| `0xDE1A8` | u32 | Number of battle history entries |
| `0xDE228` | u64 array | Switch address of each turn's first history entry |
| `0x1536FF` | u8 | Quest the battle is for (151 or more = none) |
| `0x16312C` | u16 | Map ID (`data/maps.json`) |
| `0x163130` | u16 | Scenario, named by the import's `scenario_title` text (`game_tables.scenario_names()`); `0xFF` outside a battle: while the game starts, and all through the monastery of a loaded save (seen live: `fe3h.at_title` tells them apart by the army) |

Battle history entry layout (the Divine Pulse list): see the module docstring and constants in `gamemem/history.py`.

When things show up (recording of A Skirmish at Dawn, Claude's last attack on Kostas):

- **The action that wins the map gets no history entry.** The count stayed at 48 from the previous action until the
  battle ended, when it dropped to 0. The tracker works that fight out from HP changes at the end of the battle
  (`BattleTracker._settle_unfiled`).
- **A level-up shows before its action is filed.** The unit's level and stats change in its battle record when the
  level-up screen opens (270.4 s). HP, the Battles/Victories counters and the history entry change only once it
  closes (277.1 s for the HP; 5 s later for Byleth's entry for the Thief 6 fight). The tracker moves the level-up to
  when its action was logged (`BattleTracker._order_growth`).
- An action's HP usually reaches the pool a read or two before its history entry (Thief 5's defeat: HP 0 at 248.3 s,
  entry at 248.9 s).

## Danger zones

The battle map shows enemy ranges two ways, and the tracker reads both (`gamemem/danger.py`, `GameMemory.battle_danger`):

- **The Danger Area** (ZR): every enemy's range, shaded purple. Global `0xDEE12` is 1 while it's on. Seen live: three
  times off and on, it was the only byte in the globals or the battle pool that followed ZR.
- **Marked enemies** (A on an enemy): that enemy's range in red, kept when the cursor moves on; A again unmarks it.
  Global `0xDD508` starts a list of them:

| Offset | Type | Meaning |
| --- | --- | --- |
| `+0x00` | u64 | Switch address of the first node of the pool (`+0x20`; seen `0x81D9F528`) |
| `+0x08` / `+0x10` | u64 / u64 | Switch address of the list's first / last node |
| `+0x18` / `+0x1C` | u32 / u32 | Nodes in the pool (100) / marks in the list |
| `+0x20` | 100 × 0x20 | Nodes: the marked unit's record (Switch address, `+0x00`; 0 once unmarked), the next node (`+0x08`, 0 at the end), the one before (`+0x10`) |

Seen live (an auxiliary battle in the Kingdom, turn 1): marking a Rogue added a node pointing at its record (the
history's arena plus the address is the record's host address, so `slot = host // 0x330`, as `decode_record` numbers
units); marking a second enemy added a node after it; unmarking the first cleared its node's record and the list
started at the second node. Nothing in the unit records changes either way.

The tiles aren't read: the game's own grid of shaded tiles wasn't found in the globals or the pool (it may be in the
heap or worked out each frame). The tracker works the tiles out itself (`frontend/src/components/battle/dangerZone.ts`:
each enemy's movement over the terrain, then its weapon's reach), which matched the game's shading on the same map.

## Map sprites: what the game draws and where it comes from

The game builds a generic unit's map sprite at runtime from two pieces of one texture atlas (DATA entry `SPRITES`,
rectangles from the main executable; `gamefiles/extract/map.py`). Each piece comes in four army colours, in the order
blue (yours, team 0), green (ally, team 2), red (enemy, team 1), yellow (third army, team 3).

| Piece | Slot | Chosen by |
| --- | --- | --- |
| Body | `309 + 4 × sprite + colour` (sprite 100-177) | The class's sprite ID by gender: `fixed_classdata.bin` section 0, u16 male at `+0x08`, u16 female at `+0x0A` |
| Mount | `1395 + 4 × MOUNTED.index(sprite) + colour` | The same sprite ID |
| Student's head | `1021 + character` (characters 0-34) | The character |
| Generic head | `1056 + 4 × (sprite − 100) + colour` | The same sprite ID as the body |
| Finished sprite (head drawn in) | `4 × character` (0-26), `112 + 8 × (character − 27)` (27-35), Rhea `184`, Sothis `188` | The character |
| Second look, in their own class | `112 + 8 × (character − 27) + 4` (27-35) | The character and class (Jeralt as a Paladin) |

Checked against the game's own unit list (prologue): Thieves and Ruffians (classes 49 and 50) share sprite 112 and
draw head `1056 + 48 + colour`, the red-haired thief in red; Kostas (character 43, no head of his own) draws the same.
Jeralt as a Paladin (class 51) draws his own second look, slots `180`-`183` (`112 + 8 × 8 + 4` + colour): mounted,
with his own head, not the Paladin body with its generic helmet head (`1056 + 140` + colour) and not his first look on
foot (`176`-`179`). The faculty characters 27-35 each have such a second look in their own class (Flayn in white,
Hanneman's hat, Gilbert's shield, Shamir's bow…); only Jeralt needs it, the others having heads of their own. Noble and Commoner (sprites 108-111) have no body (the importer builds headless ones from
characters' finished sprites for generic Nobles and Commoners); Noble's generic head slots (`1088`-`1095`) are empty,
Commoner's (`1096`-`1103`) hold grey heads. A student in either class wears their finished sprite (Byleth as a
Commoner, the house leaders as Nobles).

The game draws the same sprite on the unit's info panel and beside the class on the Skill Level page.

### Looked for in memory and not found (so far)

- **No sprite, body or head ID in the unit's battle record.** Searched every byte and u16 of all 20 records of the
  prologue for 112/113 (the thief sprite), the head set (83-86, slots 1104-1107) on every thief and 135/136/175-178/
  1196-1197 on Jeralt: no offset matches.
- **No pairing of body and head slots in the heap.** Scanning 3.2 GiB of heap for u16/u32 head slot 1106 within 64
  bytes of body slot 759 (thief, red), or 1197 near 850 (Jeralt, green), gives dozens of chance matches with no
  common layout.
- **Pointers to the unit records.** Each record's Switch address appears in the heap: a block around
  `0x248764a1xxx` holds many pointers per unit, and an array of `0x330`-byte objects (one per non-player unit,
  thieves and the off-map allies, none for Byleth or the leaders) points at its record from `+0x1DC`. It looks like
  AI state; nothing in it is a sprite ID. The map's drawing objects haven't been found.

To keep looking: diff the heap around those pointer blocks while one unit changes class (a Seal), or while the map
redraws a unit that changes army. The probe scripts used for all of this read through `GameMemory` (connect,
`read()` until `_copies` is set, `battle_units()`, `capture_battle()` for the raw pool).

## Game tables (not memory, but needed to read it)

`fixed_persondata.bin` section 0, `0x50`-byte rows by character ID: `+0x12` u16 name ID, `+0x14` u16 (0 on every row
looked at), `+0x16` and `+0x18` u16 IDs (the character ID for students; the generic Thief, 164, holds 60 and 110:
unknown, probably portrait and voice), `+0x1A` class, `+0x1B` age, `+0x1C` birth month (1-based), `+0x1E` birth day,
`+0x24` allegiance, `+0x26` gender. More in `gamefiles/extract/data.py`.
