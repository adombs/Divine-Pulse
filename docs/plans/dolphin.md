# GameCube and Wii: Path of Radiance and Radiant Dawn on Dolphin

A deeper plan for the two Tellius games, step 8 of the [build order](build-order.md). It builds on the
[architecture plan](many-games-architecture.md) and the GameCube and Wii row of
[games and emulators](games-and-emulators.md#gamecube-and-wii). Statements about the games and Dolphin are general
knowledge, unchecked here: [Verify first](#verify-first) lists what to check before any code.

## The games

| Game | Console | What matters for a companion |
|---|---|---|
| Path of Radiance | GameCube | Bonus experience spent between chapters, laguz units that transform, biorhythm, forging, a skill capacity per unit |
| Radiant Dawn | Wii | Four parts with armies that split and meet, a save transfer from Path of Radiance, battle saves mid-chapter, third-tier classes, skills moved between units with scrolls |

Both are long, turn-based and played in challenge runs, which suits the Roster, Fallen, History and run rules. Radiant
Dawn's battle saves are close to what Divine Pulse already handles for rewinds: a player reloading mid-chapter is a
branch in the battle's timeline (`timelineTree.ts`), not a new battle.

## What a player would get

| Feature | Fit | Notes |
|---|---|---|
| Roster: stats, class, level, items, weapon ranks, skills | Yes | Stat set HP, Str, Mag, Skl, Spd, Lck, Def, Res, plus Con, Wt and Mov; ranks E to SS |
| Bonus experience | Yes | A run-level number between chapters; a small Roster line |
| Laguz gauge | Battles | Transformed or not, in the battle log |
| Fallen units | Yes | Both games are permadeath |
| Recorded battles | Yes, later | Turn, phase, who fought; Radiant Dawn's battle saves as timeline branches |
| Radiant Dawn's armies by part | Yes | A run's army changes by part: Recruitment's "joined" list (`recruitment.ts`) per part |
| Supports | Partly | Support points per pair; Radiant Dawn's are bond and support levels |

## Reading Dolphin

Dolphin keeps the console's RAM in one block of host memory: 24 MiB (MEM1, console address `0x80000000`) on the
GameCube, plus 64 MiB (MEM2, `0x90000000`) on the Wii. Community tools that read it find the block by its size and
mapping, then check the game's six-character ID at the start of MEM1. That fits the architecture plan's
`ConsoleMemory` (one for GameCube, one for Wii) and one `EmulatorLocator` for Dolphin:

- On `release/2.0.0`, `system/memory.py`'s `Region` records size, whether a region is a mapped view, and its file, as
  the Eden locator uses to find the Switch's memory; a Dolphin locator filters the same way.
- **Big-endian**: every value read from these consoles is byte-swapped against today's little-endian Switch reads. A
  shared reader helper per console keeps that out of the game readers.
- **Game ID** at the start of MEM1 names the game and region, so detection doesn't depend on window titles (Dolphin's
  title does show the game's name, which `game_in_title` could match as a first step).

### How Dolphin fits today's reader

`backend/app/gamemem/emulators.py` describes an emulator as an `Emulator` with a `MemoryLayout`, and that protocol is
the Switch's: `module_regions`, `main_candidates(process, header)`, `heap_regions` and `arena_candidates`. Dolphin
needs a smaller answer, the host address of MEM1 (and MEM2 on the Wii):

| Today (Switch) | Dolphin equivalent |
|---|---|
| `Fastmem.arena_candidates`: host address of Switch address 0, found among mapped regions | `mem1_base` (24 MiB, console `0x80000000`) and `mem2_base` (64 MiB, `0x90000000`, Wii only), found the same way: `Region.mapped`, `Region.size` and `Region.file` (`system/memory.py`) |
| `main_candidates(process, header)`: the main program, found by its header | The six-character game ID at the start of MEM1 names the game and region |
| `heap_regions`: where the units' battle copies live | Not needed at first: both games keep their unit data in MEM1 |
| `readers.py` `READERS`: `auto`, `eden`, `ryujinx`, `recomp` | Adds `dolphin`; `auto` keeps filtering by `runs_here` |

Dolphin, like Eden, maps the console's memory as a view of one shared block, which is why `Region` already records
`mapped` and `file`: the Eden locator's way of finding "a view of the same file at a known size" is the starting point.
The difference is the size test (exactly 24 MiB, then 64 MiB) and the check afterwards (the game ID rather than a
program header).

### Byte order in today's decoders

Every decoder in `backend/app/gamemem/` reads little-endian: about 65 `struct` calls use `"<"`, and one
`int.from_bytes` says `"little"`. The GameCube and Wii are big-endian. That rules out sharing a decoder between Three
Houses and the Tellius games by passing a different offset table; each console needs its own small helper
(`u16(block, offset)`, `u32(block, offset)` reading `">"`), and game readers use only the helper. Pointers inside MEM1
are console addresses (`0x80xxxxxx`), so the helper also turns a pointer into an offset in the block, and rejects one
outside MEM1 and MEM2 rather than reading a wrong place. A unit test on a synthetic block with known big-endian values
pins this down before any game reader exists.

### Per-game unit shape

Both games keep stats the frontend doesn't know (`reference/types.ts` fixes `STAT_KEYS` to Three Houses' nine, with
Dex and Charm): Skl, Con, Wt (Radiant Dawn) and Mov, with Str and Mag apart as in Three Houses. Weapon ranks run E to
SS (`reference/weaponRanks.ts` stops at `S+` and has plus ranks the Tellius games don't). Skills are per unit, with a
capacity in Path of Radiance: `AbilityInfo.equipped` (`domain/readings.py`) can carry them, and the capacity is a new
field. Laguz units have a gauge and a transformed state that exist only in battle. As for GBA and DS, this waits for
the architecture plan's per-game key tables: until the Roster, Planner and rank filters read their keys from the game's
description, a Tellius reader has nowhere to put its numbers.

### Recording and tests without the game

`gamemem/recorder.py`'s `BattleRecorder` stores byte blobs with word-level diffs and is console-free, but a whole MEM1
(24 MiB) per frame is far more than a Three Houses roster blob, so a Tellius recorder keeps only the unit table and the
chapter state, as Three Houses' keeps globals, roster and history blobs rather than all of memory. Radiant Dawn's battle saves fit the existing timeline: a reload shows as
the turn counter going back, which `components/battle/timelineTree.ts` already draws as a branch for
Three Houses' rewinds. Tests follow
`tests/test_gamemem_captures.py`: captures from the player's own disc stay outside the repository behind the
`needs_captures` marker, and CI runs on a synthetic 24 MiB block with a made-up game ID at the start and a unit table
written big-endian at the found offset.

## Data tables

Names, classes, items and growths from the player's own disc image, read through an import like today's Game files
page (`backend/app/gamefiles`): a GameCube or Wii image holds a file system the importer would unpack. Nothing shipped
or committed. Community documentation exists for both games; check each source's licence before relying on it.

### Reading the disc without a new dependency

A GameCube disc image starts with the game ID (6 bytes at `0x000`) and the offset and size of its file system table
(`0x424`, `0x428`), so a small `gamefiles/gcm.py` could list and read its files without a library. Wii discs are
harder: the game's partition is encrypted, and many players keep images in Dolphin's compressed formats (RVZ, WIA,
GCZ), which need a decoder. Two ways keep that out of the app:

1. **Extracted files**: Dolphin can extract a disc's whole file system from the game's Properties. The import asks for
   that folder instead of the image, and reads the game's own files from it. No decryption or decompression in Divine
   Pulse, at the cost of one extra step for the player, explained on the Game files page.
2. **Plain GameCube images** read directly through `gcm.py`, since Path of Radiance's ISO is neither encrypted nor
   compressed when kept as an ISO.

Either way the files go where Three Houses' imported files go today, never into the repository. A full image decoder
stays a later, separate proposal with its own cost.

## What is reusable, and what is new

- **Reusable**: process memory and scans, runs and backups, deaths and membership, History, timelines for battle saves,
  the Roster with capability checks, the ruleset check.
- **Shared with GBA and DS**: the `ConsoleMemory` level, game-ID detection, per-game stat keys and rank lists (here up
  to SS), ROM or disc import.
- **New**: the Dolphin locator, big-endian helpers, two game readers, disc reading (a GameCube image reader, or extracted files for Wii; a full image decoder
  would be a new dependency, proposed on its own), Radiant Dawn's part structure on a run.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| 1 | Detect: GameCube and Wii consoles, Dolphin, the game ID | Small | Low |
| 2 | Path of Radiance roster and falls | Medium | Medium: first big-endian reader |
| 3 | Radiant Dawn roster by part, the save transfer's effect on the run | Large | Medium to high |
| 4 | Battles for both, with Radiant Dawn's battle saves as branches | Large | High |
| 5 | Disc import for names and tables, from extracted files or a plain ISO | Medium | Medium |

After GBA stage 2, so `ConsoleMemory` exists; each stage its own approved issue. A new console layer for two games makes
this the largest step per game in the build order, which is why it sits late.

## Stage 0: a time-boxed spike

Before stage 1 is proposed, one session with the player's own Path of Radiance (US) in Dolphin answers the riskiest
questions, with nothing merged:

1. List Dolphin's mapped regions with `ProcessMemory.regions()` and keep the 24 MiB views; read the first six bytes.
   **Exit**: exactly one region starts with the game's ID, found again after restarting Dolphin and the game, on
   Windows at least.
2. At a unit's status screen, search MEM1 big-endian for the unit's HP, level and Str, as `docs/game-memory.md`
   records Three Houses' roster. **Exit**: a stride between units that holds for three units.
3. Write both into `docs/game-memory-por.md` with how each was confirmed, and the dead ends.

If step 1 finds no single 24 MiB view, the locator needs Dolphin's own help (its debugger or a memory-watch feature)
and the plan is revised before any stage is proposed.

## Verify first

1. How Dolphin maps emulated RAM on Windows, macOS and Linux today, and whether the block is a named shared mapping.
2. The game IDs for each release, from the player's own disc image.
3. The unit structure in Path of Radiance (US) and Radiant Dawn (US and EU differ), and where bonus experience lives.
4. How Radiant Dawn's battle saves show in memory, and whether a reload can be told from a new turn.
5. A disc-image reader's licence and size, for the import.
6. Whether Dolphin's Extract feature gives the whole file system for both games, in a form the import can read.
