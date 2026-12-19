# Switch: Engage, Three Hopes and Warriors next to Three Houses

A deeper plan for the other Fire Emblem games on the Switch, on the emulators Divine Pulse already reads, and what real
hardware allows. [Supporting other Fire Emblem games](../other-games.md) chose Engage and sized the split from Three
Houses; this plan goes game by game and emulator by emulator. Statements about the games are general knowledge,
unchecked here: [Verify first](#verify-first) lists what to check before any code.

## Why the Switch is cheapest

The hardest, most platform-specific part of Divine Pulse is already built for the Switch and is game-free:

| Part | Where | Game-specific? |
|---|---|---|
| Finding the Switch's memory in Eden (fastmem views) | `gamemem/emulators.py`, `Fastmem` | No |
| The same in Ryujinx, Ryubing and Astris (guest RAM block) | `gamemem/ryujinx.py`, `GuestRam` | No |
| Process memory on Windows, macOS (signed helper) and Linux | `system/memory*.py`, `system/macos/dp_memreader.c` | No |
| Telling games apart | The main program is found by its `MOD0` header (`gamemem/fe3h.py`, `MODULE_HEADER`), which every Switch program has, then matched against Three Houses' known build IDs (`VERSIONS`, `_find_main`); every read checks the build ID again (`_read_once`) | The check exists; only the list of build IDs is per game. `gamefiles/nso.py` reads a dump's `build_id` for a new game's list |
| Importing game files from a dump | `gamefiles/` (NSP unpacking, title IDs in `dump.py`) | Unpacking is general; the extractors are Three Houses' |

So a second Switch game starts at its own reader and tables, not at memory access. On `release/2.0.0`, the game list
(`domain/games.py`) gets entries with `console="switch"`, and `known_programs()` (`running_games.py`) already lists
the Switch emulators for every Switch game.

## The games

| Game | Kind | What a companion could show | New for the app |
|---|---|---|---|
| **Engage** | Turn-based | Roster, classes, emblem rings and their bond levels, inherited skills, bond rings, battles with Engage turns and Break | Rings as a new kind of equipment; Engage meter and transformations in the battle log |
| **Three Hopes** | Action | Roster, classes and mastery, strongholds, the war map's progress; Three Houses' characters | No turn log, map or replay: only roster, classes and progress capabilities |
| **Warriors** (2017) | Action | Roster, classes and weapon forging, History mode progress | The same as Three Hopes, with a different engine |

Engage is the only one whose battles fit the battle log, map, replay and History as they are. Three Hopes shares Three
Houses' cast, so the Characters page and portraits could be reused, but its data is its own.

## Emulators

| Emulator | Today | For another game |
|---|---|---|
| Eden (and yuzu forks with fastmem) | Supported: `Fastmem` layout | Same layout; only the main-program check changes |
| Ryujinx, Ryubing, Astris | Supported: `GuestRam` layout | Same |
| FE3H Recomp | Three Houses only (`recomp.py`) | Not applicable |
| Other yuzu forks | Not listed by name; added by path in Settings (stage 1 of #352) | Works if they keep fastmem: the `requirement` text on `Emulator` already tells the player |

The `memory_reader` setting (`gamemem/readers.py`) chooses among Switch readers. With several Switch games it stays a
per-console choice (architecture plan step 6); the game comes from the main program's build ID.

## Real hardware

A Switch without custom firmware gives no other program access to a game's memory. Homebrew sysmodules on modified
consoles can serve memory over the network, but Divine Pulse should not ask players to modify a console, and such
modules change often. Out of scope unless the maintainer decides otherwise; the [mobile plan](mobile.md) covers what a
player away from the PC can still get.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| 0 | Probe Engage (as `other-games.md` stage 0): a memory map like `docs/game-memory.md` | Medium to large | Needs the maintainer's copy and time |
| 1 | Engage is "detected": its build IDs in the game list, so the app names it instead of saying Three Houses isn't running | Small | Low |
| 2 | Engage roster: units, classes, rings, inherited skills | Large | Medium |
| 3 | Engage battles: the log and map first | Large | Medium to high |
| 4 | Three Hopes roster and progress, no battles | Medium | Medium |
| 5 | Warriors, if players ask | Medium | Medium |

Three Houses' reader can't mistake Engage for Three Houses today: `_find_main` accepts a main program only when its
build ID is one of `VERSIONS`, and `_read_once` checks it again before every read. Stage 1 is only about naming
Engage when it is running, so it can wait for stage 0.

## Verify first

1. Each game's main program build IDs for the versions players run, read from the player's own dump.
2. That Eden's fastmem and Ryujinx's guest RAM layouts hold for Engage and Three Hopes (they should: they're the
   emulator's, not the game's).
3. Engage's unit and ring structures (stage 0).
4. Whether Three Hopes keeps a roster structure close to Three Houses' (shared developer lineage), or nothing carries
   over.
