# 3DS: Awakening, Fates and Echoes

A deeper plan for the three 3DS games on Citra and its forks. #352 already plans Awakening (stages 3 and 4); this
covers what comes with and after it: what each game needs from the app, how the Citra family could be read, what Fates
and Echoes add, and the order. It builds on the [architecture plan](many-games-architecture.md) and the 3DS row of
[games and emulators](games-and-emulators.md#3ds). Statements about the games and emulators are general knowledge,
unchecked here: [Verify first](#verify-first) lists what to check before any code.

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

- **FCRAM in the process.** The 3DS's main memory (128 MiB, more on the New 3DS) is one large host allocation in
  Citra. `system/memory.py`'s `Region` already records whether a region is a mapped file or shared memory and its
  size, which is how the Eden locator finds the Switch's memory; the same filter by size may find FCRAM.
- **Citra's scripting RPC**, a local UDP server that reads memory by address, if the forks kept it and the player can
  turn it on. It would avoid scanning, at the cost of a setup step.
- **Addresses inside FCRAM** are not fixed the way GBA and DS ones are: the game's heap moves between sessions, so a
  game reader searches for its unit table, the way Three Houses' battle pool is found in the heap
  (`docs/game-memory.md` on `release/2.0.0`, "Battle pool"), rather than reading constants as for its roster.

One locator serves all three games, so Fates and Echoes cost only their readers once Awakening's works.

### The heap search Three Houses already does, applied to a 3DS game

Three Houses' battle copies sit at moving heap addresses, and `gamemem/fe3h.py` already finds them. The same pattern
fits a 3DS unit table found inside FCRAM:

| Step | Three Houses today (`release/1.6.0`) | A 3DS game |
|---|---|---|
| Where to look | `emulator.layout.heap_regions(process)`: the emulator says which regions can hold the game's heap | The Citra locator gives one region: FCRAM's host allocation |
| What to look for | `BATTLE_MARKER`, 9 fixed bytes that sit `BATTLE_MARKER_TO_COPY` (`0x14`) before every unit record | A fixed pattern next to each unit record, found in stage 0 (a class or character ID pair at a known offset, or the record's own header) |
| Searching | `system/memory.search()`, in `SEARCH_CHUNK` pieces, or the reader's own `search` where it has one (the macOS helper searches without copying memory over) | The same function. FCRAM is 128 MiB (256 MiB on a New 3DS), smaller than the Switch heap regions searched today |
| Telling real records from leftovers | `is_live_copy(slot, copy)` compares each hit with the roster's slot; the best per character (highest level, then stats) wins | Without a fixed roster to compare with, check the record itself: plausible level (1 to 30), class ID in the class table, stats under the class caps |
| Cost | Off the read loop: `_scan_in_background` runs it on a thread, and the next reads use the addresses found (`_hints`), checked again on each read | The same: search once when the game is found and after a chapter loads; read the found addresses every tick |

So the reading side of a 3DS game needs no new search machinery. The new work is the pattern and the plausibility
check (stage 0), and deciding when to search again: Three Houses searches when a battle starts, a 3DS game would
search when the found addresses stop passing the check (a chapter or save loaded).

Two things to confirm in stage 0, since they decide whether this works as it does on the Switch:

1. That Citra keeps FCRAM as one host allocation the locator can tell apart by size (it is how `Region` filtering
   finds the Switch's memory in Eden; Citra's own allocation may be split or reserved differently on each OS).
2. That Awakening keeps its army in one table of fixed-size records, as Three Houses keeps its roster, rather than
   records scattered through the heap with pointers between them. If scattered, the search finds each unit's record
   one by one, as the battle copies are found today, and costs about the same.

### How the Citra family fits today's reader

On `release/1.6.0`, `backend/app/gamemem/emulators.py` describes an emulator as an `Emulator` (name, executables, a
`MemoryLayout`, a requirement shown when the game isn't found), and `readers.py`'s `READERS` maps the
`memory_reader` setting (`auto`, `eden`, `ryujinx`, `recomp`) to tuples of them. The `MemoryLayout` protocol is the
Switch's: `module_regions`, `main_candidates(process, header)`, `heap_regions` and `arena_candidates` (where Switch
address 0 sits, `Fastmem` looking just past Eden's 4 GiB block). Citra answers two of those questions:

| Today (Switch) | Citra family equivalent |
|---|---|
| `arena_candidates`: host address of Switch address 0 | `fcram_base(process)`: host address of FCRAM, the region of FCRAM's size (128 or 256 MiB) |
| `main_candidates(process, header)`: find the game's main program by its header | Not needed to find units: the game is named by the window title (`game_in_title` on `release/2.0.0`), and its code sits outside FCRAM |
| `heap_regions`: where the battle copies live | FCRAM itself, the one region searched |
| `module_regions` | Not needed |

As for DS, that argues for the architecture plan's smaller per-console layout rather than three empty methods.
`release/2.0.0` already has the other half: `domain/games.py` lists the five forks as `EmulatorProgram`s with
`console="3ds"`. Today that list only recognises the program; joining it to a reader means one `Emulator` per fork
sharing a single `CitraLayout`, and a `citra` entry in `READERS`. `runs_here` keeps Auto honest without change: every
fork ships for Windows, macOS and Linux, so all five are looked for everywhere.

`Emulator.requirement` is the place for the one setup step the scripting RPC would need ("turn on the scripting server
in Citra's debug settings", if stage 0 chooses it), the same way Eden's line asks for fastmem today.

### Per-game unit shape

The frontend's unit model is Three Houses': `reference/types.ts` fixes `STAT_KEYS` to
`hp, str, mag, dex, spd, lck, def, res, cha` and `SKILL_KEYS` to the eleven Three Houses skills, and `api.ts` types a
unit's `skills` against them. The 3DS games differ in ways that touch every page reading those keys:

| | Three Houses | Awakening and Fates | Echoes |
|---|---|---|---|
| Stats | `hp str mag dex spd lck def res cha` | HP Str Mag Skl Spd Lck Def Res, Mov (no Charm) | HP Atk Skl Spd Lck Def Res, Mov (one attack stat, to confirm) |
| Progress per weapon | Eleven skill ranks with points | Weapon ranks E to S per type (Fates adds A+ and its own types) | None: arts learned from weapons by use |
| Score | eBST over the nine stats | Needs its own formula; hidden until one is designed | Same |
| Growths | Character + class | Character + class, and for children the parents' growths | Character + class |

So, as the DS plan says for its games, each 3DS stage depends on the architecture plan's per-game key tables: the
Roster's columns, eBST and the Planner's targets read their keys from the game's description. Echoes is the first case
with no rank table at all, which is a useful test that pages hide a section rather than show an empty one.

Children (Awakening and Fates) are the new shape: a unit whose growths and starting class come from two other units
of the run. The run's membership records (`domain/units.py`, `infrastructure/persistence.py`) and Recruitment would record a child's parents with the unit, and the Planner shows the
inherited class set read from the game rather than worked out by Divine Pulse.

## Data tables

Names, classes, items, skills and growths from the player's own game files, as Three Houses does today through the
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
| #352 stage 3 | FCRAM locator for the Citra family; Awakening's unit table mapped in `docs/game-memory.md` | Large | High: first non-Switch reader, needs the running game |
| #352 stage 4 | Awakening roster, supports, pair-up, then battles | Large | Medium |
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

Before #352 stage 3 is built, one session with the player's own Awakening dump in Azahar answers the riskiest
questions, with nothing merged:

1. List Azahar's process regions; keep those exactly 128 or 256 MiB. **Exit**: one region, found again after
   restarting Azahar and the game, on at least one OS.
2. At a unit's status screen, search that region for the unit's HP, level and Str as consecutive values, as
   `docs/game-memory.md` records Three Houses' roster. **Exit**: a stride between units that holds for three units,
   and the table found again at a new address after reloading the save.
3. Pair two units, and watch which bytes change in both records. **Exit**: the field that says who carries whom.
4. Write all of it to a `docs/game-memory-fe13.md`, with how each was confirmed and the dead ends.

If step 1 fails on every OS, the locator falls back to the scripting RPC (Verify first, 2), and #352 stage 3 gains a
setup step; the plan is revised before that stage is built.

## Verify first

1. Where FCRAM sits in each fork's process on Windows, macOS and Linux, and whether it is a mapped region.
2. Whether Azahar and Lime3DS kept Citra's scripting RPC, and whether it is on by default.
3. Awakening's unit structure and how pair-up is stored (#352 stage 3 does this).
4. How Echoes records a Turnwheel use, and whether the turn history is kept in memory like Three Houses' Divine Pulse
   list.
5. Fates' version flag, so a run knows Birthright, Conquest or Revelation without asking.
6. Echoes' stat set (whether Atk replaces Str and Mag) and how a unit's learned arts are stored.
7. The RomFS container and compression each game uses, and their title IDs per region and update.
