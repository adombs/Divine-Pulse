# Switch 2

What Divine Pulse can and can't do for Switch 2 players, now and later. Statements about the console, games and
emulators are general knowledge, unchecked here.

## Where things stand

- **Fire Emblem: Fortune's Weave** is announced for the Switch 2. Nothing about its memory or files is known.
- **Switch games on a Switch 2** (Three Houses, Engage, Three Hopes) run on real hardware, which gives no other program
  access to a game's memory, as on the first Switch ([Switch plan](switch.md#real-hardware)).
- **No Switch 2 emulator** is usable today. Divine Pulse reads emulators' memory (`gamemem/emulators.py`,
  `gamemem/ryujinx.py`), so until one exists there is nothing to read.

## What could be done without memory access

| Idea | What a player gets | Size | Why not now |
|---|---|---|---|
| A run kept by hand | Enter units, classes and falls yourself; History, Fallen and rules work on what you enter | Large: every page assumes read data | Much work for a small audience; the maintainer's call |
| Reading a capture card's video | The app watches the screen and reads numbers from it | Very large, fragile | Text recognition on game screens is a project of its own, and a new dependency |
| Save files | Read progress from a save the player copies off the console | Medium | Saves can't be copied off a console without modifying it, which the [Switch plan](switch.md#real-hardware) leaves out |

None is recommended now. A run kept by hand is the only one that helps every console at once (it would also serve
real-hardware Switch players) and could be proposed on its own if players ask.

## When an emulator appears

Nothing in the app blocks adding it:

1. A `Console` value for the Switch 2 and an `EmulatorProgram` entry, as 2.0.0 added the 3DS (`domain/games.py` and
   `infrastructure/running_games.py` on `release/2.0.0`).
2. A memory locator behind the architecture plan's `ConsoleMemory`, as for every other console.
3. Fortune's Weave as a "detect" game first, then a probe like `docs/game-memory.md` before any reader.

## A run kept by hand, in the code

If players ask for it, a hand-kept run needs no new storage. What the app saves from the game already goes through two
ports in `backend/app/application/ports.py` (on `release/1.6.0`):

- `RunRepository.put_unit` and `apply_units` store units, the same calls a read from the game ends in.
- `BattleRepository.add` stores one battle, which History, Fallen and the rules read back.

The roster's update path, `RosterUpdates.apply` in `application/roster_tracking.py`, takes `UnitStatsReading` values
and decides what changed. A hand-entry form could build those same readings, so the Roster's change rules and the
fallen-unit links (`application/death_links.py`) would treat typed units like read ones. What it can't reuse: the
battle log, which is built turn by turn from memory, and anything that depends on reading the map.

| Stage | What a player gets | Size | Risk |
|---|---|---|---|
| 1. Units by hand | Add and edit units, classes and levels on the Roster; a unit marked fallen counts in Fallen and the rules | Medium: one form, writes through `put_unit` | Low: no new storage, no game access |
| 2. Battles by hand | Record a battle's name, result and who fell; it shows in History | Medium | Low; the battle page shows less than a read battle, which needs plain copy saying why |
| 3. Pick a game with no reader | The new-run flow offers games the app can't read, with stages 1–2 as their only source | Small after the architecture plan's game registry | Players may expect reading; the copy must say it is hand-kept |

This helps every console without an emulator, not only the Switch 2, which is why it belongs after the
[architecture plan](many-games-architecture.md)'s game registry and not before.

## What adding an emulator touches today

On `release/1.6.0` the emulator list is one tuple, `EMULATORS` in `backend/app/gamemem/emulators.py`. An entry is an
`Emulator(name, executables, layout, requirement)`:

- `executables`: the program names to look for, per OS, which `running()` filters through the platform layer's
  `runs_program` so each OS only looks for its own.
- `layout`: a `MemoryLayout`, which gives `region_starts()` the places the guest's memory may start. The only one,
  `Fastmem`, looks just past Eden's 4 GiB block; a Switch 2 emulator would need its own, found by a probe.
- `requirement`: the line shown when the game isn't found (Eden's says fastmem must be on).

`names()` builds "Eden" or "Eden, X or Y" for the messages that use it. Eden is still named elsewhere, though: in
`gamemem/fe3h.py`, `readers.py`, `history.py`, `danger.py`, `recomp.py` and `ryujinx.py`, in `domain/settings.py`, and in
`infrastructure/launch_with_game.py`. A second emulator means going through those for Eden-only assumptions (some are
comments, some are behaviour, such as launching with the game). The game side, the reader, is still the larger part for
an unknown game.

## The recompilation route

An emulator is not the only way a game reaches a PC. FE3H Recomp, a static recompilation of Three Houses that runs as
a native Windows program, is already supported, and how it was added shows the cheapest path for any later console:

- `gamemem/recomp.py` gives it its own `MemoryLayout`, `Native`: there is no emulated memory to find, because the
  runtime keeps guest addresses equal to host addresses inside a fixed window (`GUEST_LO` to `GUEST_HI`). Its
  `module_regions`, `heap_regions` and `arena_candidates` only filter the process's regions to that window.
- Everything after finding the process (the roster, battle copies, the battle history) is the Eden reader's
  (`fe3h.py`), because the recompiled game lays out its data exactly as the Switch build does.
- It joined the readers list as one more entry, `RECOMP_EMULATORS` in `readers.py`, with no change to the game side.

So if a Switch 2 game, or a Switch game in its Switch 2 edition, ever runs as a recompilation, the work is a `Native`
style layout with that runtime's window, plus a check that the game's data layout matches a build already read. That
is smaller than an emulator locator, and much smaller than a new game reader. A Switch 2 edition of a Switch game
that changes the data layout is a new reader, as for any other game.

## When to look again

The plan stays parked until one of these is true; each is something a loop run can check from public sources and
write up as a proposal, never as code:

| Signal | What it opens |
|---|---|
| An emulator or recompilation runs a Switch 2 game on Windows, macOS or Linux | Stage "When an emulator appears" above, for that program |
| Fortune's Weave is confirmed turn-based with a persistent roster | The Roster, battle log and History fit; plan its reader after the probe |
| Players ask for a run kept by hand (issues or discussions) | "A run kept by hand" stage 1, proposed on its own |
| A Switch game's Switch 2 edition ships with new data | Compare its data layout against the Switch build before assuming reuse |

## Verify first

1. Whether a Switch 2 emulator exists that runs Fortune's Weave, and how it lays out the console's memory.
2. Whether Fortune's Weave is turn-based with a roster (so the Roster, battle log and History fit), or something else.
