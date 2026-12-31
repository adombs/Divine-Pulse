# 3DS: Awakening, Fates and Echoes

A deeper plan for the three 3DS games on Citra and its forks. #352 already plans Awakening (stages 3 and 4); this
covers what comes with and after it: what each game needs from the app, how the Citra family could be read, what Fates
and Echoes add, and the order. Awakening's reader is written (pull requests #618 and #624 into `release/2.0.0`), so
what is said here about reading Awakening was seen in the running game; its memory map is
`docs/game-memory-awakening.md` on that branch. It builds on the [architecture plan](many-games-architecture.md) and the
3DS row of [games and emulators](games-and-emulators.md#3ds). Statements about Fates, Echoes and the emulators other than Lime3DS
are general knowledge, unchecked here: [Verify first](#verify-first) lists what to check before any code.

## The games, and what each asks of the app

| Game | What is new for Divine Pulse | Existing feature it maps onto |
|---|---|---|
| Awakening | Pair-up (a unit carried by another), supports up to S with marriages, child units from paralogues, five equipped skills, reclassing with Second Seals, Casual and Classic modes | Roster, Fallen (Classic only), the Planner (class and skill targets), Supports |
| Fates (Birthright, Conquest, Revelation) | Three versions with different armies and chapters, My Castle between battles, Dragon Veins, attack and guard stance, Phoenix mode | A run's version is like Three Houses' route: chosen once, decides who can join (`routeRules.ts`, Recruitment) |
| Echoes: Shadows of Valentia | Two armies (Alm's and Celica's) on one map of the continent, no weapon ranks, skills learned from weapons, dungeons, **Mila's Turnwheel** rewinding turns | The Turnwheel is Divine Pulse under another name: the rewind indicator (`RewindIndicator.tsx`), timelines (`Timelines.tsx`, `timelineTree.ts`) and the run's Divine Pulse counts carry over |

Echoes is the closest fit to what Divine Pulse already does with rewinds; Awakening is the most played and #352's
choice. Fates' three versions are three games' worth of data on one reader.

## Capabilities each adds

The architecture plan sends a capability list with each run. Beyond today's ("roster", "battles", "map", "supports",
"battalions", "routes"):

| Capability | Awakening | Fates | Echoes | What the pages do with it |
|---|---|---|---|---|
| `pair_up` | Yes | Yes (attack and guard stance) | No | Roster and battle log show who carries whom |
| `children` | Yes | Yes | No | Recruitment lists child units with the paralogue that brings them |
| `skills_equipped` | Yes (5) | Yes (5) | From weapons | The unit card's skills section |
| `weapon_ranks` | Yes | Yes | No | Armory and Before battle hide rank checks |
| `rewinds` | No | No | Yes (Turnwheel) | Rewind indicator, timelines, rewind counts |
| `permadeath_mode` | Casual/Classic | Phoenix/Casual/Classic | Casual/Classic | Fallen and deaths only in Classic |

## Reading the Citra family

`release/2.0.0` already finds Citra, Azahar, Lime3DS, Mandarine and Borked3DS by executable (`CITRA_FAMILY` in
`domain/games.py`) and the open game by window title (`game_in_title`). Reading needs one `EmulatorLocator` for the
family behind a `ConsoleMemory("3ds")`:

- **FCRAM in the process.** Tested in Lime3DS 2118.2 on Windows: one ordinary allocation, always 256 MiB (the New 3DS's
  size), in a region a little larger, starting `0x40` bytes in. `gamemem/citra.py` finds it by that size. macOS and
  Linux, and the other forks, haven't been tried.
- **Addresses.** A game's heap pointers are one offset into FCRAM: `0x14000000` for Awakening. Games built for later
  system versions are expected to use `0x30000000`, which `Fcram(linear=…)` already takes; Fates and Echoes have to
  show which they use.
- **Citra's scripting RPC** still answers in Lime3DS (UDP port 45987), 32 bytes at a time. It returned the same bytes
  as reading the process, so it isn't needed. It stays the way in if FCRAM can't be found on some system.

One locator serves all three games, so Fates and Echoes cost only their readers.

### What Awakening taught, and what to try first in the next game

The plan expected a table of fixed records found by a marker beside each one, as Three Houses' battle copies are. The
game turned out differently, and the way it was found should carry over better than any address:

| Question | Expected | Found in Awakening | For Fates and Echoes |
|---|---|---|---|
| How the army is kept | One table of fixed-size records | A table of 8 armies, each the first and last of a linked list of units | Look for the same table first: same studio, same console. Not checked |
| How to find it | A byte pattern beside each unit | The table's own shape: indexes 1 to 7, 12 bytes apart. One match on both maps tried | The same search; the entry size may differ |
| Telling a real one from leftovers | Plausible level, class and stats | Every unit points back at its army's entry, which is stricter and needs no game data | The same check |
| Stats | Read from the record | Not stored: the character's base + the class's base + gains, read from the records the unit points at | Expect sums, and compare with the status screen before anything else |
| Names | From the player's game files | From the text the game has loaded, in its own language | No importer needed for a roster, if the archive is there too |
| Cost | Search once, then read each tick | About 0.5 s for the first read, under 1 ms after | The same |

Searching again happens when a check fails (a save loaded, the emulator closed), with a longer wait after each search
that finds nothing.

### How it joins today's reader

The Switch's `MemoryLayout` questions (`module_regions`, `main_candidates`, `heap_regions`, `arena_candidates`) weren't
bent to fit: `citra.py` is a locator of its own, and `awakening.py` reads through it. The five forks come from
`CITRA_FAMILY` in `domain/games.py`, all looked for on every system. `infrastructure/awakening_tracking.py` applies a read
to the run. That is a second example for the architecture plan's per-console layout, drawn from code instead of
guessed.

### Per-game unit shape

The frontend's unit model is Three Houses': `reference/types.ts` fixes `STAT_KEYS` to
`hp, str, mag, dex, spd, lck, def, res, cha` and `SKILL_KEYS` to the eleven Three Houses skills, and `api.ts` types a
unit's `skills` against them. The 3DS games differ in ways that touch every page reading those keys:

| | Three Houses | Awakening and Fates | Echoes |
|---|---|---|---|
| Stats | `hp str mag dex spd lck def res cha` | HP Str Mag Skl Spd Lck Def Res, Mov (no Charm) | HP Atk Skl Spd Lck Def Res, Mov (one attack stat, to confirm) |
| Progress per weapon | Eleven skill ranks with points | Awakening: six weapon types, E to A at 0, 15, 35, 60 and 90 points (tested). Fates: its own types and a higher rank, to confirm | None: arts learned from weapons by use |
| Score | eBST over the nine stats | Needs its own formula; hidden until one is designed | Same |
| Growths | Character + class | Character + class, and for children the parents' growths | Character + class |

Awakening's stats, ranks and hidden pages are done in #618 and #624 (`frontend/src/games.ts` says what a game has).
So, as the DS plan says for its games, each further 3DS stage depends on the architecture plan's per-game key tables: the
Roster's columns, eBST and the Planner's targets read their keys from the game's description. Echoes is the first case
with no rank table at all, which is a useful test that pages hide a section rather than show an empty one.

Children (Awakening and Fates) are the new shape: a unit whose growths and starting class come from two other units
of the run. The run's membership records (`domain/units.py`, `infrastructure/persistence.py`) and Recruitment would record a child's parents with the unit, and the Planner shows the
inherited class set read from the game rather than worked out by Divine Pulse.

## Data tables

Awakening's roster needs none of this: names, classes, items and skills come from the running game, so a player can
start without importing anything. What isn't in the unit records, growths for one, and an Archive for the game, would
still come from the player's own game files, as Three Houses does today through the
Game files page (`backend/app/gamefiles`): a decrypted dump of the cartridge or eShop title, which 3DS players already
make to run the game in Citra. Nothing is shipped or committed. A per-game folder under `backend/app/data/` and
`frontend/src/reference/`, as the architecture plan says, with the Three Houses schema reused for the concepts that
match.

### Reading the game's files

Citra plays decrypted dumps: a cartridge image (`.3ds`/`.cci`), an installed title (`.cia`), or the extracted RomFS.
A small `gamefiles/ctr.py` beside today's Switch readers (`archive.py`, `tables.py`, `nso.py`) would walk an NCCH's
RomFS (a level-3 IVFC tree with a directory and file table) to give the import a file system, the same job `archive.py`
does for Three Houses' DATA0/DATA1. In the Fire Emblem 3DS games most data files are thought to be LZ-compressed
(type `0x11`, LZ77 with longer lengths) and packed in Intelligent Systems' own container, with text in message
archives; both to confirm per game. `dump.py`'s approach carries over: it identifies a dump by content (title IDs,
`SUPPORTED_BUILDS` by hash), so a 3DS import checks the NCCH's title ID against known Awakening, Fates and Echoes IDs
per region, and the update's version against the builds the reader was mapped on.

Encrypted dumps are not handled: the import asks for a decrypted one, as 3DS players already make for Citra, and never
asks for console keys.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| #352 stage 3 | FCRAM locator for the Citra family; Awakening's units mapped in `docs/game-memory-awakening.md` | Built in #618 | Left: macOS, Linux and the other forks |
| #352 stage 4 | Awakening roster (built in #618 and #624), supports, pair-up, then battles | Large | Medium: battles need turns and deaths, neither found yet |
| A | The `GameModule` boundary drawn from Three Houses and Awakening together (architecture plan step 1) | Medium | Medium |
| B | Echoes: roster without ranks, weapon skills, the Turnwheel through the existing rewind handling | Medium | Medium |
| C | Fates: one reader, three versions; My Castle left out at first | Large | Medium to high: three data sets |

Echoes before Fates: smaller, and it proves the rewind handling works for a second game.

## Recording and tests without the game

`gamemem/recorder.py`'s `BattleRecorder` stores each battle as byte blobs (globals, roster, history) with word-level
diffs between frames, with nothing Switch-specific in the format, so a 3DS unit table records the same way and History
replays it. Tests follow `tests/test_gamemem_captures.py`: captures from the player's own game stay outside the
repository behind `needs_captures`, and CI runs on **synthetic FCRAM images**: a `bytearray` of FCRAM's size with
made-up unit records written at a moving offset. That covers the locator (the right-sized region chosen, others
skipped), the search and the plausibility check (a record with level 0, an unknown class ID or a stat over its cap is
rejected), and the unit decoder, with no game data in the repository.

## Stage 0: a time-boxed spike

Awakening's spike passed on Windows on 2026-12-28 (steps 1 and 2 below; pairing units wasn't tried). For Echoes, then
Fates, one session with the player's own copy in Lime3DS or Azahar, with nothing merged:

1. Point `citra.py` at the emulator. **Exit**: FCRAM found, again after a restart.
2. Search for Awakening's army table shape, then for the units it leads to. If it isn't there, search for one unit's
   level, EXP and HP as three bytes in a row, as Awakening keeps them. **Exit**: three units read, the same after
   reloading the save.
3. Add up base, class and gains, and compare every stat with the status screen. **Exit**: all right for three units.
4. Look for `MESS_ARCHIVE` in memory. **Exit**: names in the game's own language, or a note that this game needs its files.
5. Echoes only: use the Turnwheel once and see what is kept of the turns before it.
6. Write it to `docs/game-memory-<game>.md`, with how each fact was confirmed and the dead ends.

## Verify first

Answered for Awakening by #618: where FCRAM sits (Lime3DS, Windows), that Lime3DS kept the scripting RPC, and how a unit is
stored. Still open:

1. FCRAM on macOS and Linux, and in Azahar, Mandarine and Borked3DS.
2. Awakening: pair-up, supports, children, the convoy, the chapter and turn, how a fallen unit is marked, and what tells
   one save from another (two saves whose avatars share a name and gender look alike today).
3. Awakening's other regions and its update: only the USA version was read.
4. How Echoes records a Turnwheel use, and whether the turn history is kept in memory like Three Houses' Divine Pulse
   list.
5. Fates' version flag, so a run knows Birthright, Conquest or Revelation without asking.
6. Echoes' stat set (whether Atk replaces Str and Mag) and how a unit's learned arts are stored.
7. The RomFS container and compression each game uses, and their title IDs per region and update.
