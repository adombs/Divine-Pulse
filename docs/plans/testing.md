# Testing many games

How Divine Pulse's tests work for one game today, and what has to change so a second, fifth or tenth game can be
tested in CI without anyone's copy of a game. A plan, not a commitment: see [the index](README.md).

Statements about the repository come from `release/1.6.0` unless another branch is named. Nothing here needs a new dependency.

## Where it stands

Three Houses is tested in three layers, and only the last needs the game:

| Layer | What it is | Where |
|---|---|---|
| Synthetic data | Made-up bytes and tables in the layout the reader parses: a roster (`helpers/synthetic_roster.py`, 240 lines, its layout taken from `app.gamemem.fe3h`), terrain grids (`synthetic_terrain.py`), a fake game-file import (`fake_import.py`), saved runs (`saved_data.py`) | `backend/tests/helpers/` |
| Stand-in emulators | `helpers/fake_emulator.py` (standard library only) maps a made-up Switch's memory the way Eden's `host_memory.cpp` and Ryubing's host and software memory modes do, so `test_memory_linux.py` runs the whole process scan on Linux CI | `backend/tests/helpers/fake_emulator.py` |
| Captures | Recordings from the maintainer's own game (roster memory, battle frames, saved runs), outside the repository. `DIVINE_PULSE_CAPTURES` points at them; tests marked `needs_captures` skip without it (`conftest.py` line 19). 10 marks in 8 files | `helpers/captures.py` |

Around them:

- CI (`.github/workflows/ci.yml`) runs `npm test` and `python -m pytest -q` on Windows, macOS and Ubuntu, then builds and
  smoke-tests the app on each (`tools/smoke_app.py`).
- `test_no_game_content.py` keeps game content out of the repository and the release.
- `test_architecture.py` checks the backend's layer directions (`backend/architecture.py`), with prohibited imports as
  cases.
- The frontend's 79 `scripts/test-*.mjs` files test pure modules with Node's own runner; none need the backend.

What assumes one game: 26 backend test files import `fe3h` directly; `synthetic_roster.py` builds only the Three
Houses slot; `fake_emulator.py` knows only Switch memory layouts; the captures folder has no per-game level.

## What each new game needs

The same three layers, per game. The cost is mostly in the first.

1. **A synthetic unit block.** For each game, a builder like `synthetic_roster.py` that writes units in that game's
   layout from its decoder's own constants, never from a dump. GBA and DS units are small fixed structs (see
   [GBA](gba.md#per-game-unit-shape), [DS](ds.md#per-game-unit-shape)); the 3DS games are larger and use pointers
   ([3DS](3ds.md)). The builder names its IDs from invented tables, as `synthetic_roster.py` does with `ABILITIES` and
   `ARTS`.
2. **A stand-in console.** One per console, not per emulator, matching the architecture's `ConsoleMemory`
   ([architecture](many-games-architecture.md#consoles-not-emulators)):
   - a process stand-in, extending `fake_emulator.py` with more layouts (melonDS and DeSmuME main RAM, Citra's FCRAM,
     Dolphin's MEM1), each named after the emulator source file it imitates, as the Switch ones are;
   - a socket stand-in for readers that ask the emulator instead of scanning it (mGBA scripting, RetroArch network
     commands): a small local server in the test that answers reads from a bytes image, so these readers run on all
     three CI systems, not only Linux.
3. **Captures, by game.** `DIVINE_PULSE_CAPTURES/<game>/…`, with the mark taking the game: `needs_captures("fe13")`
   skips unless that game's folder is there. Three Houses' captures move to `fe3h/` once, in the same pull request as
   the mark change.

## Shared checks every game passes

Written once against the architecture's `GameModule` protocol and run for every registered game, so a new game gets
them without writing them:

- **Decoding round trip:** the synthetic builder's units decode back to the values it wrote.
- **Partial reads:** a block cut short or partly unreadable gives no units or fewer, never an exception (the Three
  Houses version of this is waiting as #487).
- **Capabilities match pages:** every capability the game declares has a page that checks it, and no page shows a
  feature the game doesn't declare (the frontend side reads `GAME_FEATURES`, which stage 2 added to `games.ts` on
  `release/2.0.0`).
- **Reference data shape:** each game's reference folder loads and its IDs cover what the synthetic builder uses.
- **No game content:** `test_no_game_content.py` learns each game's file signatures (ROM headers, NCCH, disc images).
- **Read-only:** no reader opens a process or socket for writing; a boundary rule in `architecture.py` alongside the
  existing ones.

A parametrised pytest fixture over the registry does this; the frontend gets the same with one `test-games.mjs` looping
over the registered games' capability lists.

## Game tests

The game test rules ([the loop's rules](../agent-loop.md#game-test-started-by-the-maintainer)) are written for one
emulator and one save folder. For many games they need, per game: where its saves live in each emulator (the
architecture's step 6 already plans save backup locations per game), the hashes before and after, and a short script
of what to try. Those scripts belong in `docs/game-tests/<game>.md`, one per game, written when the reader is built.

## Steps

Each its own pull request, after the matching architecture step; none changes what players see.

| Step | Change | After | Size |
|---|---|---|---|
| 1 | Captures by game: `fe3h/` folder, `needs_captures(game)` | Architecture step 1 | Small |
| 2 | The shared checks, run for Three Houses only | Architecture step 2 | Medium |
| 3 | Socket stand-in, with a test of the socket `ConsoleMemory` backend | Architecture step 3 | Small |
| 4 | Per game: synthetic builder, stand-in layout, game test script | With that game's reader | Medium each |

## Risks

- **Synthetic layouts copy the decoder's mistakes.** A builder written from the decoder's constants can't catch a
  wrong offset; only captures and game tests do. Each game keeps at least one capture test, run by the maintainer before
  its release.
- **Captures nobody else has.** Every capture test is skipped in CI, so a reader can rot unseen. The shared checks are
  what CI can promise; the release checklist should list which captures were run.
- **CI time.** Three systems × two Python versions already; the shared checks are pure and fast, but process stand-ins
  for many emulators should stay Linux-only, as today.
