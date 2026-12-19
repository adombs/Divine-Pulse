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

## Data tables

Names, classes, items and growths from the player's own disc image, read through an import like today's Game files
page (`backend/app/gamefiles`): a GameCube or Wii image holds a file system the importer would unpack. Nothing shipped
or committed. Community documentation exists for both games; check each source's licence before relying on it.

## What is reusable, and what is new

- **Reusable**: process memory and scans, runs and backups, deaths and membership, History, timelines for battle saves,
  the Roster with capability checks, the ruleset check.
- **Shared with GBA and DS**: the `ConsoleMemory` level, game-ID detection, per-game stat keys and rank lists (here up
  to SS), ROM or disc import.
- **New**: the Dolphin locator, big-endian helpers, two game readers, disc-image unpacking (likely a new dependency,
  proposed on its own), Radiant Dawn's part structure on a run.

## Order, size and risk

| Stage | What | Size | Risk |
|---|---|---|---|
| 1 | Detect: GameCube and Wii consoles, Dolphin, the game ID | Small | Low |
| 2 | Path of Radiance roster and falls | Medium | Medium: first big-endian reader |
| 3 | Radiant Dawn roster by part, the save transfer's effect on the run | Large | Medium to high |
| 4 | Battles for both, with Radiant Dawn's battle saves as branches | Large | High |
| 5 | Disc import for names and tables | Medium | Medium: new dependency |

After GBA stage 2, so `ConsoleMemory` exists; each stage its own approved issue. A new console layer for two games makes
this the largest step per game in the build order, which is why it sits late.

## Verify first

1. How Dolphin maps emulated RAM on Windows, macOS and Linux today, and whether the block is a named shared mapping.
2. The game IDs for each release, from the player's own disc image.
3. The unit structure in Path of Radiance (US) and Radiant Dawn (US and EU differ), and where bonus experience lives.
4. How Radiant Dawn's battle saves show in memory, and whether a reload can be told from a new turn.
5. A disc-image reader's licence and size, for the import.
