# DS: Shadow Dragon and New Mystery of the Emblem

A deeper plan for the two Nintendo DS games, building on the [architecture plan](many-games-architecture.md), the DS
row of [games and emulators](games-and-emulators.md#ds) and the [GBA plan](gba.md), whose console-memory approach it
shares. Statements about the games and emulators are general knowledge, unchecked here: [Verify first](#verify-first)
lists what to check before any code.

## The games

| Game | Releases | What matters for a companion |
|---|---|---|
| FE11, Shadow Dragon | Japan, US, Europe, Australia | A remake of the first game: reclassing between classes of a group, forging, and side chapters that open only when the army is small. Normal and Hard modes |
| FE12, New Mystery of the Emblem | Japan only; played in English through a fan translation | An Avatar unit, base conversations, reclassing, and a Casual mode in which fallen units come back after the chapter |

Small armies and side chapters that reward losing units make FE11 a natural fit for the Roster's Fallen tracking and
the run rules (`Ruleset.tsx`, the ruleset check against recorded battles). FE12's Casual mode means a run must know
whether deaths are permanent before it counts a unit as fallen.

## What a player would get

| Feature | DS fit | Notes |
|---|---|---|
| Roster: stats, class, level, items, weapon ranks | Yes | GBA-like stat set (HP, Str, Mag, Skl, Spd, Lck, Def, Res, Mov; Con in FE11 and FE12 to check), ranks E to S |
| Fallen units | Yes, with the mode | FE12 Casual: a fall is recorded as "fell, returned after the chapter", never as a death |
| Recorded battles: turns, level-ups, falls | Yes | Same battle tracking and History, Three Houses-only parts hidden by capability |
| Reclass history | Yes | The class history proposal for Three Houses (#331) carries over: reclassing is part of both games |
| Side-chapter conditions (FE11) | Yes | A small "army size" note: how many units the next side chapter allows, from the game's rule |
| Supports | FE12 only | FE11 has no support conversations; FE12's are support points per pair |
| Battle map | Later | Terrain and tiles from the player's own ROM, as for GBA |

## Reading memory

Main RAM is one 4 MiB block at console address `0x02000000`. Both emulators keep it as one host allocation, which
suits the architecture plan's split into `ConsoleMemory("ds")` and one `EmulatorLocator` per emulator.

| Emulator | Ways in, best first | Detection |
|---|---|---|
| melonDS | A process scan for the 4 MiB block; its GDB stub where the build has it | Executable name; the window title shows the ROM's file name |
| DeSmuME | Its Lua scripting (Windows builds), answering reads over a local socket; a scan as fallback | Executable name, then the header |

**Finding the block**: the DS firmware copies the cartridge header to the top of main RAM (around `0x027FFE00`) when a
game starts. The header holds a 12-character title and a 4-character game code, so a scan for a 4 MiB region whose
last bytes hold a plausible header both locates main RAM and names the game and region. This is the step to verify
first; if it holds, DS needs no emulator cooperation at all.

On `release/2.0.0`, `system/memory.py`'s `ProcessMemory.regions()` already lists committed regions with sizes, and
`search` scans them, so a DS locator is mostly a filter on region size plus a header check.

## Data tables

Both games keep their data in the ROM's file system as packed archives, likely compressed. As for GBA, read names,
classes, items and growths from the **player's own ROM** through an import like today's Game files page
(`backend/app/gamefiles`), never shipping or committing them. FE12's fan translation replaces text, so names come from
the player's copy in whatever language it has.

## What is reusable, and what is new

- **Reusable**: process memory and scanning, run storage and backups, deaths and membership, History, the Roster with
  capability checks, the ruleset check (a rule like "no reclassing" or "small army" maps onto it).
- **Shared with GBA**: the console-memory level, header-based detection, per-game stat keys and rank lists, ROM import.
  Building GBA first leaves DS with only its locators and game readers.
- **New**: the 4 MiB locator for melonDS and DeSmuME, two game readers, the FE12 mode flag on a run, packed-archive
  reading in the ROM import.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| 1 | Detect: DS console, melonDS and DeSmuME, the header in main RAM | Small | Low, once the header copy is confirmed |
| 2 | FE11 US roster and falls, on melonDS | Medium | Medium: the first DS addresses |
| 3 | FE11 recorded battles; side-chapter note | Medium | Medium |
| 4 | FE12 (translation): roster, Casual mode, supports | Medium | Medium to high: translation patches may move data |
| 5 | DeSmuME locator; the map | Medium, large | Medium, high |

After GBA stage 2 at the earliest, so that `ConsoleMemory` exists, and each stage as its own approved issue.

## Verify first

1. The header copy near the top of main RAM in melonDS and DeSmuME, and that each keeps main RAM as one 4 MiB block.
2. The unit table in FE11 US and EU, and whether the FE12 translation moves it.
3. How FE12 marks Casual mode, and how a fall shows in memory in each mode.
4. melonDS's GDB stub and DeSmuME's Lua on Windows, macOS and Linux.
5. The archive and compression formats in each ROM, from community documentation whose licence allows use.
