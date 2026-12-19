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

## Verify first

1. Whether a Switch 2 emulator exists that runs Fortune's Weave, and how it lays out the console's memory.
2. Whether Fortune's Weave is turn-based with a roster (so the Roster, battle log and History fit), or something else.
