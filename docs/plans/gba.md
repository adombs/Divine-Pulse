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

## Verify first

1. mGBA's scripting on Windows, macOS and Linux: whether a script can serve reads over a socket, and how the player
   would load it (a one-time step Divine Pulse explains, or a bundled script file).
2. RetroArch's memory read command with each GBA core, and whether it is off by default.
3. The unit table's EWRAM offset in FE8 US, EU and JP, and in FE7; whether the FE6 translation moves it.
4. The header bytes for each game and region, from the player's ROM, never from a list copied into the repository.
5. The licence of every community document used for structure layouts or growth tables.
