# Supporting other Fire Emblem games

A plan, not a commitment: nothing here is built. Each stage below needs its own approved issue
([the loop's rules](agent-loop.md#approval) count support for another game as separate, costed work). Statements about
this repository come from the code. Statements about other games are general knowledge that nobody has checked against
a copy or a running game here.

## Which game next

| Game | Platform | For | Against |
|---|---|---|---|
| **Fire Emblem Engage** (suggested) | Switch | The same emulators and memory access; a roster-and-class game like Three Houses | A different engine and developer setup, so no file format or memory layout can be assumed to carry over |
| Fire Emblem Warriors: Three Hopes | Switch | Shares characters with Three Houses | An action game: no turn-based battle log, map, outlook or turn history |
| Awakening, Fates, Echoes | 3DS | Popular, turn-based | New emulators and a new address space on every platform |
| Path of Radiance, Radiant Dawn and earlier | GameCube, Wii, GBA and older | Long-standing community documentation | The same, and a different set per console |

Engage is the only candidate that reuses the hardest cross-platform part, reading a Switch emulator's memory.

## What is specific to Three Houses

| Area | Size (lines, December 2026) | Reuse for Engage |
|---|---|---|
| `backend/app/system/` (process memory, platform layer) | about 2,400 | As is |
| `gamemem/emulators.py`, `ryujinx.py` (where the Switch's memory is) | about 240 | Mostly. Both find the game by searching for its main program, so the search must tell the games apart. `recomp.py` is Three Houses only |
| `gamemem/`, the rest (roster, battle, combat, history, threat, terrain, skills) | about 3,800 | Rewrite: every offset, structure and formula |
| `gamefiles/` and the game-file importers | about 3,200 | Title IDs, build ID and extractors are Three Houses'. NSP unpacking may be reusable |
| `domain/` | about 2,600 | Mixed. Stat keys include `cha`; skill keys, ranks, battalions, houses and routes, and the eBST choices are Three Houses' |
| `application/`, `infrastructure/` | about 6,700 | Run, settings and backup handling is general in shape; battle tracking, polling, reference tables and the save title ID are not |
| `frontend/` pages and `reference/` data | the largest part | Shell, runs, settings and export are general; Roster, Planner, Characters, Classes, Supports, battalions and the wiki text are not |

Two assumptions run through everything:

- **A run doesn't say which game it is.** `Run` (`domain/runs.py`) has `schema_version` 1 and no game field.
- **One set of imported game files.** Reference lookups assume the one imported game.

## What a second game would have to provide

Read from memory:

1. Build identification, and where the main program is.
2. The roster: character IDs, class, level, experience, stats, items, abilities and proficiencies. For Engage also
   the emblem rings and bond rings, which have no Three Houses counterpart.
3. The save's identity (chapter, play counters), so runs and rollbacks are recognised.
4. In battle: unit copies, positions, turn and phase; later terrain, enemy movement and the game's turn history.

Imported from the player's own dump (never committed, see
[contributing](../.github/CONTRIBUTING.md#no-game-files-in-the-repository)): names and descriptions, class and item
tables, growths, portraits and icons, then maps and music.

## Stages

Sizes are rough: small is days, medium a few weeks, large a month or more of focused work.

| Stage | What it delivers | Size | Needs the game | Stop if |
|---|---|---|---|---|
| 0. Probe | A written memory map and file-format notes for the chosen game, like [game-memory.md](game-memory.md) | Medium to large | Yes: the maintainer's own copy | The roster can't be found again reliably after a restart, or the files can't be read |
| 1. Separate the game | A game identity on runs (new schema version, old saves read as Three Houses), and a boundary that Three Houses' reader, tables, importer and pages sit behind. No player-visible change | Large | For regression testing | It can't be done in small, behavior-preserving pull requests |
| 2. Roster tracking | Detect the game, import its names and tables, show a live Roster in a run | Large | Yes | — |
| 3. Reference pages | Characters, classes, items and portraits | Medium to large | Dump only | — |
| 4. Battles | Log and map first; outlook, replay and history only if the data exists | Large, open-ended | Yes | — |

Do stage 0 before stage 1: a boundary designed from one game would be a guess. Stage 2 is the first a player gets
anything from.

## Costs and risks

- Stage 0 needs the maintainer to own, dump and play the game. The maintenance loop can't do it alone.
- Stages 1 and 2 touch saved data and the tracking loop, where a mistake affects every Three Houses player.
- Every later feature has two games to be built for and tested against.
- New dependencies for the other game's file formats may be needed; each would be proposed on its own.
- Game updates change offsets, so each supported game adds builds to keep up with.

## Decisions for the maintainer

1. Is Engage the right candidate, and do you have a copy to probe?
2. Is the ongoing cost of two games acceptable?
3. If yes, open an issue for stage 0 only.
