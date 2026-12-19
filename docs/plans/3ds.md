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

## Data tables

Names, classes, items, skills and growths from the player's own game files, as Three Houses does today through the
Game files page (`backend/app/gamefiles`): a decrypted dump of the cartridge or eShop title, which 3DS players already
make to run the game in Citra. Nothing is shipped or committed. A per-game folder under `backend/app/data/` and
`frontend/src/reference/`, as the architecture plan says, with the Three Houses schema reused for the concepts that
match.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| #352 stage 3 | FCRAM locator for the Citra family; Awakening's unit table mapped in `docs/game-memory.md` | Large | High: first non-Switch reader, needs the running game |
| #352 stage 4 | Awakening roster, supports, pair-up, then battles | Large | Medium |
| A | The `GameModule` boundary drawn from Three Houses and Awakening together (architecture plan step 1) | Medium | Medium |
| B | Echoes: roster without ranks, weapon skills, the Turnwheel through the existing rewind handling | Medium | Medium |
| C | Fates: one reader, three versions; My Castle left out at first | Large | Medium to high: three data sets |

Echoes before Fates: smaller, and it proves the rewind handling works for a second game.

## Verify first

1. Where FCRAM sits in each fork's process on Windows, macOS and Linux, and whether it is a mapped region.
2. Whether Azahar and Lime3DS kept Citra's scripting RPC, and whether it is on by default.
3. Awakening's unit structure and how pair-up is stored (#352 stage 3 does this).
4. How Echoes records a Turnwheel use, and whether the turn history is kept in memory like Three Houses' Divine Pulse
   list.
5. Fates' version flag, so a run knows Birthright, Conquest or Revelation without asking.
