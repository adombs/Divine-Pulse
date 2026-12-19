# GBA: The Binding Blade, The Blazing Blade and The Sacred Stones

A deeper plan for the three Game Boy Advance games: what a player would get, how each emulator could be read, what the
code already has, and the order to build it in. It builds on the [architecture plan](many-games-architecture.md) and
the GBA row of [games and emulators](games-and-emulators.md#gba). Statements about the games and emulators are general
knowledge, unchecked here: [Verify first](#verify-first) lists what to check before any code.

## Why GBA is worth a plan of its own

- **Permadeath is the series' core**, and Divine Pulse's fallen-unit tracking (`domain/deaths.py`, the Roster's Fallen
  group, See how they fell) fits these games as they are. Ironman and challenge runs of FE7 and FE8 are common.
- **The memory is a fixed map**: 256 KiB of work RAM (EWRAM) at console address `0x02000000` and 32 KiB (IWRAM) at
  `0x03000000`. A reader needs console addresses, not a search through a Switch heap.
- **The structures are documented** by decompilation and hacking communities (unit, class and item tables, chapter
  state), which shortens the reading work, but every address differs between regions and fan translations.

## The games

| Game | Releases | Notes for a reader |
|---|---|---|
| FE6, The Binding Blade | Japan only; played in English through a fan translation | The translation may move text and tables; read stats only from structures it doesn't touch |
| FE7, The Blazing Blade | Japan, US, Europe | Lyn's tale, then Eliwood's or Hector's story: the "route" is a mode, chosen at the start |
| FE8, The Sacred Stones | Japan, US, Europe | Eirika's and Ephraim's routes split mid-game; a world map with optional battles (skirmishes, Tower of Valni, Lagdou Ruins) |

## What a player would get

| Feature | GBA fit | Through which part of today's code |
|---|---|---|
| Roster with stats, class, level, items, weapon ranks | Yes | `UnitStatsReading` (`domain/readings.py`) with GBA stat keys; Roster with capability checks |
| Fallen units and how they fell | Yes, the best fit | `deaths.py`, `membership.py`, the Fallen window |
| Recorded battles: turns, who fought, level-ups | Yes, from the chapter state and unit table each turn | Battle tracking and History, with the Three Houses-only parts (Divine Pulse, battalions, gambits) hidden by capability |
| Growth luck, stat caps | Yes: growth rates are fixed per character | Growth card and Luck column, fed by per-game reference data |
| Supports | Partly: support points per pair are kept in the unit data | Supports page by capability; the Three Houses support tables don't apply |
| Battle map | Later: the tile map and unit positions are in memory, terrain art is not ours to ship | The map layer needs per-game terrain from the player's own ROM |
| eBST, battalions, Part I/II routes, Divine Pulse rewinds | No | Hidden by capability |

## Reading memory, emulator by emulator

One `ConsoleMemory("gba")` that answers "`n` bytes at console address `a`", and one `EmulatorLocator` per emulator
([architecture plan](many-games-architecture.md#consoles-not-emulators)). Each emulator has a different way in:

| Emulator | Ways in, best first | Detection |
|---|---|---|
| mGBA | Its scripting (Lua, a small script that answers reads over a local socket); its GDB stub; a scan of its process for the EWRAM block | Executable name; the window title shows the ROM's file name, so also read the cartridge header |
| RetroArch (mGBA, VBA-M, gpSP cores) | Its network commands, which read core memory when the player enables them in RetroArch's settings; a scan as fallback | Executable name, then the loaded core and the header |
| NanoBoyAdvance | A scan of its process: no scripting known | Executable name and the header |

The **cartridge header** (title and a four-letter game code at `0x080000A0`–`0x080000AF` in the ROM's address range)
names the game and region whatever the ROM file is called, so detection reads it once a locator has the console's
memory. Today's detection (`infrastructure/running_games.py` on `release/2.0.0`) matches executables and window
titles; GBA needs the header step after it, because `game_in_title` would rarely find a name in a file name.

A scan has to find a 256 KiB block with no fixed header of its own. Candidates: a structure the game keeps at a known
EWRAM offset with recognisable contents (the first unit's character pointer points into ROM, `0x08xxxxxx`), checked
against the header's game code. A supported way in (scripting, network commands) avoids that and should come first.

### How a GBA emulator fits today's reader

`backend/app/gamemem/emulators.py` describes an emulator as an `Emulator` (name, executables, a `MemoryLayout`, the
requirement shown when the game isn't found). The `MemoryLayout` protocol is the Switch's: `module_regions`,
`main_candidates(process, header)`, `heap_regions` and `arena_candidates`, all answered by scanning a `ProcessMemory`
(`system/memory.py`: `regions()`, `read(address, size)`). A GBA game needs two answers instead: where EWRAM starts and
where IWRAM starts, plus one read of the cartridge header.

| Today (Switch) | GBA equivalent |
|---|---|
| `Fastmem.arena_candidates`: host address of Switch address 0 | `ewram_base` and `iwram_base`: host addresses of `0x02000000` (256 KiB) and `0x03000000` (32 KiB) |
| `main_candidates(process, header)`: the main program, found by its header | The cartridge header at `0x080000A0` names the game and region; there is no program to find |
| `heap_regions`: where the units' battle copies live | Not needed: the games keep units and chapter state in EWRAM |
| `readers.py` `READERS`: `auto`, `eden`, `ryujinx`, `recomp` | Adds `mgba`, `retroarch` and `nanoboyadvance`; `auto` still filters by `runs_here` |

The bigger difference is that the best ways in are **not a process scan at all**. mGBA's scripting and RetroArch's
network commands answer reads over a local socket, so the GBA `ConsoleMemory` needs two backends behind the same
"`n` bytes at console address `a`" call:

- **Socket**: a small client that asks the emulator for a range and gets bytes back. No host addresses, no scan, the
  same code on every OS. The emulator must have the feature on (a script loaded, or RetroArch's network commands
  enabled), which the Game setting's requirement line explains, as "Eden's fastmem setting must be on" does today.
- **Process scan**: today's `ProcessMemory`, with a locator that finds the two blocks. The fallback for
  NanoBoyAdvance and for players who won't enable scripting.

A socket read is slower than a direct read, so the reader should ask for whole blocks (the unit table, the chapter
state) once per poll rather than field by field; GBA's memory is small enough that one 256 KiB read per poll is also
possible if the socket allows it.

### Per-game unit shape

The backend's `UnitStatsReading` (`domain/readings.py`) keeps stats as `values: dict[str, int]`, so it already
accepts other keys. The frontend is where Three Houses is fixed: `reference/types.ts` sets `STAT_KEYS` to
`hp, str, mag, dex, spd, lck, def, res, cha` and `SKILL_KEYS` to the eleven Three Houses skills, and
`reference/weaponRanks.ts` lists ranks with pluses (`E` to `S+`). A GBA unit has `hp, str, skl, spd, lck, def, res,
con, mov` (the architecture plan's `stat_keys`; one stat serves as Str and Mag), weapon ranks rather than skills (Sword, Lance, Axe, Bow, Staff, Anima, Light,
Dark) and ranks `E` to `S` with no pluses. So GBA stage 2 depends on the architecture plan's per-game key tables, as
the DS plan does: the Roster's columns, the Planner's targets and the rank filters read their keys from the game's
description, and eBST stays hidden for a GBA run until a GBA score is designed.

### Recording and tests without the game

`gamemem/recorder.py`'s `BattleRecorder` stores frames of byte blobs with word-level diffs between them, and nothing
in it is Switch-specific. GBA's whole EWRAM is 256 KiB, so a frame can hold the unit table and chapter state blobs,
and the diffs stay small because only a few words change per turn. Tests follow `tests/test_gamemem_captures.py`:
captures from the player's own game stay outside the repository behind the `needs_captures` marker, and CI runs on
**synthetic memory**: a 256 KiB `bytearray` with a made-up unit table at the found offset and a made-up header in a
separate ROM-range buffer. For the socket backend, a fake server in the test answers reads from that buffer, so the
client, the decoder and the "feature not enabled" message are all tested without an emulator.

## Data tables

Characters, classes, items and growth rates live in the ROM. Two options, which can be combined:

1. **Read them from the player's own ROM**, as Three Houses reads the player's game files today (the Game files page,
   `gamefiles`): nothing is shipped, every region and translation works, and names come out in the ROM's language.
   The ROM is the player's, never committed ([contributing](../../.github/CONTRIBUTING.md#no-game-files-in-the-repository)).
2. **Ship small reference tables** for growths and caps written from community documentation, only where its licence
   allows. Names still come from the ROM.

Weapon ranks are E to S with no plus ranks, so the frontend's rank list (`frontend/src/reference/weaponRanks.ts`,
which has the plus ranks) becomes per game. The stat set is HP, Str/Mag, Skl, Spd, Lck, Def, Res, Con and Mov (all three games keep
Str and Mag in one stat), which is the architecture plan's `stat_keys`.

### Reading the ROM

A GBA ROM has no file system: the game's tables sit at fixed offsets that differ by game, region and translation,
reached through pointers in the code. Today's importers (`backend/app/gamefiles`: `archive.py`, `nso.py`, `g1t.py`,
`msgdata.py`) read the Switch's archives and don't apply. A GBA import would be a new, small `gamefiles/gba.py`:

1. Check the dump: the header's title (12 bytes at `0xA0`), game code (4 bytes at `0xAC`) and complement check byte
   (`0xBD`), compared against the game codes Divine Pulse supports, read from the player's ROM, never a copied list.
2. Find each table by its pointer at a per-version offset (character, class and item tables, growths), written into a
   per-game description once and checked by the table's expected shape (a known number of fixed-size records).
3. Decode names: the games compress their text, so names need the game's text decoder, documented by the
   decompilation projects. If that is too much for a first stage, names can come from a small table of character IDs
   to names typed in by hand per game, with the ROM import added later.

The output goes where Three Houses' imported files go today (the Game files page, the app's data folder), never into
the repository.

## What is reusable, and what is new

| Reusable as it is | Needs a GBA form | New |
|---|---|---|
| `system/memory.py`: `ProcessMemory`, `search`, process and window lookups | `EmulatorProgram` with `console="gba"` and the three emulators | `ConsoleMemory` for GBA, three locators |
| Runs, backups, `Run.game`, History storage | `GameId`, `Console` literals (or the `GameModule` registry) | One game module per game on a shared GBA base, with per-region offsets |
| Deaths, membership, the Fallen window, Recruitment's joined list | Roster columns and charts by `stat_keys` | ROM import for names and tables |
| Toasts, settings, spoilers, exports | Capability checks on every page | Header-based detection |

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| 1 | Detect: GBA console, the three emulators, the header read; the game shows as "detected" like Awakening in 2.0.0 | Small | Low |
| 2 | FE8 US roster through mGBA scripting: stats, class, items, ranks, deaths | Medium | Medium: the first non-Switch reader shapes `ConsoleMemory` |
| 3 | FE7 and FE6 (translation) rosters on the same base; RetroArch and NanoBoyAdvance locators | Medium | Medium: region and translation offsets |
| 4 | Recorded battles: turns, phases, deaths in battle, level-ups | Medium | Medium |
| 5 | Supports, growth luck and caps from the ROM's tables | Small | Low |
| 6 | The battle map from the ROM's tile sets | Large | High: art from the ROM, drawn by the app |

FE8 first: one route split, a single region to start with, and the best-documented memory. Each stage is its own
approved issue, after #352's Awakening reader settles the `GameModule` boundary, as the architecture plan says.

## Stage 0: a time-boxed spike

Before stage 1 is proposed, one session with the player's own FE8 US ROM in mGBA answers the riskiest questions, with
nothing merged:

1. Load a scripting file in mGBA that serves reads on a local port, and read the header from Python. **Exit**: the
   title and game code come back, on Windows at least, and again after reopening mGBA.
2. With the game at a unit's status screen, read EWRAM through that socket and search it for the unit's HP, level
   and Str, as `docs/game-memory.md` records Three Houses' roster. **Exit**: a stride between units that holds for
   three units, and the same offset after a restart.
3. Write both into a `docs/game-memory-fe8.md` with how each was confirmed, and the dead ends.

If step 1 fails on any OS, the process-scan backend moves first for that OS, and the plan is revised before any
stage is proposed.

## Verify first

1. mGBA's scripting on Windows, macOS and Linux: whether a script can serve reads over a socket, and how the player
   would load it (a one-time step Divine Pulse explains, or a bundled script file).
2. RetroArch's network command for reading memory with each GBA core: its name, port, whether it is off by default,
   and whether it reads by console address or by the core's own memory map.
3. The unit table's EWRAM offset in FE8 US, EU and JP, and in FE7; whether the FE6 translation moves it.
4. The header bytes for each game and region, from the player's ROM, never from a list copied into the repository.
5. The licence of every community document used for structure layouts or growth tables.
6. How mGBA and NanoBoyAdvance hold EWRAM in their process: one 256 KiB allocation, or inside a larger block.
