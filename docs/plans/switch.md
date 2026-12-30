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

## What a second Switch game reuses, module by module

The table above is about reaching memory. Past that, the reading code splits three ways: parts with no game in them,
parts that are Three Houses' layout, and parts that are Three Houses' rules. Line counts are from `release/1.6.0`.

| Module | Lines | Kind | For Engage, Three Hopes or Warriors |
|---|---|---|---|
| `gamemem/emulators.py`, `ryujinx.py`, `readers.py` | 92, 147, 33 | Console | Reused as they are |
| `gamemem/fe3h.py` | 917 | Mixed | Finding the main program (`MODULE_HEADER`, `_find_main`, the build ID check in `_read_once`) is console-level and moves out with the architecture plan; the roster offsets, `decode_roster`, the player block and `save_fingerprint` are Three Houses' and stay |
| `gamemem/units.py`, `skills.py` | 199, 71 | Layout | Per game. The idea (decode a slot, turn it into a reading for `handlers.py`) carries over; the offsets don't |
| `gamemem/battle.py`, `history.py`, `fog.py`, `danger.py` | 278, 235, 41, 49 | Layout | Per game. Engage only: the others have no turn-based battles to read |
| `gamemem/combat.py`, `pairing.py`, `threat.py`, `terrain.py` | 676, 576, 223, 161 | Rules | Three Houses' combat formulas and movement. Engage has its own (Engage attacks, Break, rings); `pairing.py`'s approach (counters plus hard rules) could be reused if Engage also keeps fight counters, which is unchecked |
| `gamemem/recorder.py` | 229 | Tooling, game-free | Imports nothing from the game: frames of raw memory, compressed. Reused for stage 0 probing once it is told which regions to save |
| `gamemem/analysis.py` | 216 | Tooling, tied | Its detectors look for fingerprints (HP that starts at max and falls, small neighbouring coordinates), which hold for any Fire Emblem; it imports `RECORD_SIZE` and the battle marker from Three Houses, so it needs those as parameters first |
| `infrastructure/polling.py` | 1070 | Orchestration | `Scanner` imports about ten Three Houses names (`decode_roster`, `EQUIPPED_WEAPON`, `fogged`, `movement`, `EQUIPMENT`...). This is the seam the architecture plan's game interface cuts; nothing Engage-specific is needed here once it does |
| `gamefiles/nso.py`, `dump.py` | 98, 141 | Console | Reused: NSO build IDs and NSP/title IDs are the Switch's |
| `gamefiles/archive.py`, `g1t.py` | 135, 44 | Engine | Three Houses' DATA0/DATA1 archive and Koei Tecmo's G1T textures. Likely to carry over to Three Hopes and Warriors (Koei Tecmo engines; unchecked), not to Engage |

So for Engage the new code is roughly the size of `fe3h.py`'s layout half, `units.py`, `battle.py`, `history.py` and
`combat.py` together (about 2,000 lines in Three Houses), plus its own game-file importer. For Three Hopes it is the
layout half and `units.py` only, since there are no turn-based battles.

### Engage's engine changes the risk

Engage is widely reported to be built on Unity with IL2CPP (unchecked here; stage 0 confirms it). If so, two things
differ from Three Houses:

- **Memory**: its units are managed objects on a garbage-collected heap, reached through pointers from static fields,
  not a fixed global array at an offset from the main program. A reader follows a pointer chain from a class's static
  data (found through IL2CPP's metadata, which names every class and field) instead of reading `main + offset`. The
  chain is stable across sessions only as long as the class layout is: a game update can move fields, so each build
  ID needs its own field offsets, as `VERSIONS` already allows.
- **Game files**: data and pictures sit in Unity asset bundles, not a DATA0/DATA1 archive. The importer is new code,
  and a new dependency if a bundle reader library is used (proposed on its own, as the rules ask).

That moves stage 2 from medium to medium-high risk. The upside is that IL2CPP metadata gives field names, so probing
may be faster than Three Houses' byte-by-byte search.

### Following pointers: what Three Houses already does

Reading Engage through pointer chains sounds new, but Three Houses' reader already follows Switch pointers. Its battle
history is a linked structure in the game's heap, and `GameMemory._switch_host(address)` (`gamemem/fe3h.py`) turns a
Switch address found in memory into a host address:

| Layout | How a Switch address becomes a host address today |
|---|---|
| Eden (`Fastmem`) | `arena + address`: one base for all of Switch memory, found once by `_find_arena` and checked against a known structure |
| Ryujinx family (`GuestRam`, `paged`) | Through the 2 MiB block the address is in: `layout.locate` finds where that block sits on the host the first time, checked with a predicate (`history.looks_like_entry`), then caches the offset per block in `_blocks`, retrying later if it fails |

An Engage reader needs exactly this, plus one step Three Houses never takes: the **first** pointer. Three Houses' roster
sits at `main + VERSIONS[...]` offsets; an IL2CPP game's units hang off a class's static fields, whose address is
itself read from the class's runtime data. A stage-0 finding would give a fixed chain per build ID
(`main + a → +b → +c`), which fits `GameVersion` as a tuple of offsets instead of one. The predicate that checks each
hop (as `looks_like_entry` does for history entries) is what keeps a stale chain from reading garbage after a game
update: a unit object whose class pointer or level field doesn't make sense stops the read rather than shows nonsense.

So `_switch_host` and the block cache move out of `fe3h.py` into the console layer with the architecture plan, and a
`follow(chain, check)` helper on top of them is the only new reading primitive Engage needs.

### Per-game unit shape

The frontend's unit model is Three Houses': `reference/types.ts` fixes `STAT_KEYS` to
`hp, str, mag, dex, spd, lck, def, res, cha` and `SKILL_KEYS` to the eleven Three Houses skills.

| | Three Houses | Engage (to confirm) | Three Hopes (to confirm) |
|---|---|---|---|
| Stats | `hp str mag dex spd lck def res cha` | HP Str Mag Dex Spd Def Res Lck Bld, Mov: Build in place of Charm | Close to Three Houses' set |
| Progress per weapon | Eleven skill ranks with points | Weapon proficiencies per class, no points; ranks on the class | Skill ranks like Three Houses' |
| Equipment beyond items | Battalion, equipped ability slots | An emblem ring (one of twelve), a bond ring, inherited skills | Battalions, strongholds |
| Score | eBST over nine stats | Needs its own; Build changes weight and weapon speed | Possibly close to eBST |

Engage needs the architecture plan's per-game key tables as much as the DS and 3DS games do; Three Hopes may reuse
most of Three Houses' keys, which is a reason to check its roster first in stage 0 (Verify first, 4).

## Stage 0 toolkit: probing a new game with what exists

The tools that found Three Houses' fields can probe another game with small changes, before any reader is written:

1. **Make `analysis.py` take the layout as parameters** (record size, marker), so its detectors run on any recording.
   Small, no behaviour change for Three Houses; a quality task that can go in a release before 2.0.0.
2. **Let the recorder save named regions** given as (start, length) pairs relative to the main program or to a
   pointer, instead of Three Houses' pool and globals. `recorder.py` already stores raw frames with no game knowledge.
3. **A probe command** in `tools/` that attaches through the existing readers, saves a recording while the maintainer
   plays a few minutes of the new game, and runs the detectors. The output is a draft memory map, written up as
   `docs/game-memory-<game>.md` in the style of `docs/game-memory.md`.

None of these touch the running app or Three Houses' reading. Each still needs the maintainer's own copy of the game
and a session in front of it, so stage 0 stays the maintainer's call.

## Recording and tests without the game

Each stage tests like Three Houses does today: captures from the maintainer's own game stay outside the repository
behind the `needs_captures` marker (`tests/conftest.py`, `tests/helpers/captures.py`), and CI runs on synthetic
memory. For Engage that means a fake process (a `ProcessMemory` whose `regions()` and `read()` serve a `bytearray`)
holding a made-up main program with a `MOD0` header and a build ID, and a chain of made-up objects at heap addresses:
the tests cover a chain followed to the units, a chain broken at each hop (stops, reads nothing), a build ID that isn't
known (not read), and the unit decoder. For the paged Ryujinx layout the fake process splits that memory into 2 MiB
blocks at scattered host addresses, so `follow` is tested through the block cache too.

## Stage 0: a time-boxed spike for Engage

One session with the maintainer's own Engage dump in Eden, nothing merged:

1. Read the main program's build ID with `gamefiles/nso.py` from the dump, and confirm `_find_main`'s `MOD0` search
   finds Engage's main program in Eden. **Exit**: the build ID read from memory matches the dump's.
2. Confirm the engine: IL2CPP's `global-metadata.dat` in the RomFS (if it is there, class and field names can be
   listed from the player's own copy, never committed).
3. Find one unit's HP and level by value search at its status screen, then walk back to a pointer that leads to it
   from the main program, and repeat after restarting Eden. **Exit**: the same chain finds three units after a restart.
4. Write it to `docs/game-memory-engage.md`, with how each step was confirmed and the dead ends.

If step 3 finds no stable chain, the reader searches the heap for unit objects the way Three Houses finds battle copies
(`_find_battle_copies`, a fixed pattern plus a plausibility check), and stage 2's risk is restated before it is
proposed.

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
| 2 | Engage roster: units, classes, rings, inherited skills | Large | Medium to high (engine, see above) |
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
5. Engage's engine (IL2CPP metadata present in the dump) and its stat set, including whether Build replaces Charm.
6. Whether a pointer chain from the main program to the units survives a restart and a save load in Eden and Ryujinx.
