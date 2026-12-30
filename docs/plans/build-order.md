# Build order

The order to build the plans in, with size and risk. Each line needs its own approved issue. Sizes as in
[other games](../other-games.md#stages): small is days, medium a few weeks, large a month or more.

| # | What | Plan | Size | Needs the game | Risk | Why here |
|---|---|---|---|---|---|---|
| 1 | Awakening's reader and roster (#352 stages 3 and 4) | [3DS](3ds.md#order-size-and-risk) | Large | Yes | Medium: stage 3 was the high one, and works on Windows | Already approved and started; the second real game shapes everything after it |
| 2 | The per-game boundary (architecture steps 1 to 6) | [architecture](many-games-architecture.md#steps) | Large | For regression tests | Medium: touches tracking | Designed from two real games, not one |
| 3 | Echoes, then Fates | [3DS](3ds.md) | Medium, then large | Yes | Low once 1 and 2 exist | Same console, same locator; Echoes' Turnwheel reuses the rewind handling |
| 4 | Phone companion | [mobile](mobile.md) | Medium | No | Medium: network exposure | Helps every game's players at once; independent of 1 to 3 |
| 5 | GBA: FE8, FE7, then FE6 | [GBA](gba.md#order-size-and-risk) | Medium for the first, small after; battles and the map extra | Yes | Low | Best-documented memory; three games for one locator |
| 6 | Engage | [Switch](switch.md#order-size-and-risk) | Large | Yes | Medium | Reuses the Switch memory access; new mechanics (rings) |
| 7 | DS: FE11, FE12 | [DS](ds.md#order-size-and-risk) | Medium | Yes | Low | Small memory, fixed map, reuses what GBA adds to `ConsoleMemory` |
| 8 | Dolphin: Path of Radiance, Radiant Dawn | [GameCube and Wii](dolphin.md#order-size-and-risk) | Large | Yes | Medium | New console layer, big-endian |
| 9 | Three Hopes, Warriors | [Switch](switch.md#order-size-and-risk) | Medium | Yes | Low | Roster only |
| — | Switch 2 | [Switch 2](switch-2.md) | — | — | — | Waits for a way to read it |

An earlier version of this table started with a build ID check so that Three Houses' reader could not read another
Switch game. That check already exists on `main`, `release/1.6.0` and `release/2.0.0`: `gamemem/fe3h.py`'s
`_find_main` accepts a main program only when its build ID is one of `VERSIONS`, and `_read_once` checks it again
before every read. Naming Engage when it runs is Switch stage 1, which waits for Engage's build IDs (stage 0).

## Where each step stands (2026-12-21)

| # | State | Where |
|---|---|---|
| 1 | Stages 1 and 2 merged on `release/2.0.0` (emulators and their games found; runs record their game; the Roster and Export Team show only what a run's game has). The maintainer lifted the hold on 2026-12-28: stage 3 and stage 4's roster are written and wait for review (#618, then #624). Left: supports, pair-up and battles, which need the running game | #352, `release/2.0.0` |
| 2 | Not started; waits for step 1 | [architecture](many-games-architecture.md#steps) |
| 3 | Not started | — |
| 4 | **Under way in 1.6.0**, ahead of the table's order because it depends on nothing above: pairing, the token-guarded stream and the companion page (stages 1 to 3) wait for review in #555; home-screen install and waking with the PC are #559; phone layouts follow the battle map's layers (#540) | #550, #555, #559, [mobile](mobile.md) |
| 5 to 9 | Not started; no spike tried yet (Awakening's own, for step 1, passed: [3DS](3ds.md#stage-0-a-time-boxed-spike)) | — |

So the next step that can move without the maintainer's copy of a game is step 4's phone layouts once #540 merges; the
next that needs one is Awakening's battles, or a stage 0 spike (below), which merges no code.

## Spikes before stages

The GBA, DS and Dolphin plans each start with a **stage 0 spike**: one session with the maintainer's own copy that
finds the console's memory in one emulator and the unit table in it, writes a `docs/game-memory-<game>.md`, and merges
no code. A spike needs nothing from steps 1 and 2, so it can run any time a copy and a free afternoon exist, and its
result is the best input to the order below:

| Spike | Emulator | Exit | If it fails |
|---|---|---|---|
| [FE8 US](gba.md#stage-0-a-time-boxed-spike) | mGBA, through its scripting | The header read over a socket; a unit stride that holds for three units, again after a restart | The process-scan locator comes first for GBA |
| [FE11 US](ds.md#stage-0-a-time-boxed-spike) | melonDS | One 4 MiB region ending in the header copy; a unit stride | DS needs the emulator's help (GDB stub or Lua); DS moves after GBA's socket backend |
| [Path of Radiance US](dolphin.md#stage-0-a-time-boxed-spike) | Dolphin | One 24 MiB view starting with the game ID; a big-endian unit stride | Dolphin needs its own debugger or memory engine; step 8 moves last |

A spike that passes moves its step up past any step whose probe hasn't been tried; one that fails moves its step down
until another way in is found. Three spikes cost less than one failed stage 2.

## What depends on what

- **Step 2 waits for step 1.** The architecture plan draws the `GameModule` boundary from Three Houses and Awakening
  together; drawn from one game it is a guess.
- **`ConsoleMemory` comes with step 2** (architecture step 3), where Eden, Ryujinx and Recomp become Switch locators.
  GBA stage 2 is the first reader to use it for something new, so DS and Dolphin wait for GBA stage 2, as their plans
  say. If GBA is set aside, DS takes its place and carries the same risk.
- **Steps 3, 5, 6, 7 and 8 wait for step 2.** Each adds a game behind the boundary rather than beside Three Houses.
- **Steps 5, 7 and 8 need architecture step 4 in full**: not only stat keys but the skill or weapon-rank keys and the
  rank list, since the frontend fixes all three to Three Houses' today (`reference/types.ts`,
  `reference/weaponRanks.ts`). A reader that lands before them has nowhere to put its numbers.
- **GBA needs architecture step 3's socket backend**, because mGBA's scripting and RetroArch's network commands are its
  best ways in. If step 3 ships with the process scan only, GBA starts on NanoBoyAdvance-style scanning, the riskier
  route.
- **Step 4 depends on nothing above.** It reads the same API every page reads, so it can be built at any time; it
  only gets more useful as games arrive.
- **Every reader needs the maintainer's copy of the game** for its probe and game tests. Which copies exist decides
  the order between 3, 5, 6, 7 and 8 more than this table does.

## Releases

A sketch of how the steps could group into versions. The maintainer names every version; this is not a schedule.

| Version | Steps | What a player gets |
|---|---|---|
| 2.0.0 | 1 | Awakening runs tracked like Three Houses runs; Three Houses unchanged |
| 2.1 | 2 | Nothing visible: the boundary, with Three Houses and Awakening behind it and a game test of both |
| 2.2 | 3 | Echoes, then Fates |
| A minor version of its own | 4 | The phone companion, for whichever games exist by then |
| Later minors | 5 to 9 | One console or game per version, so a failed probe holds back one release, not several |

Keeping step 2 in a release with no new game means any regression in Three Houses tracking is found before a third
game depends on the new boundary.

## When a step goes wrong

- **A probe can't find the game's data again after a restart** (the stop rule in each plan): leave the game's
  reader unbuilt, keep it "detected" only, and move to the next step that has a copy and a documented layout.
- **Awakening's FCRAM locator fails on macOS or Linux** (it works on Windows, in Lime3DS): Awakening ships for Windows
  first, and the other systems use Citra's scripting RPC, which Lime3DS still answers ([3DS](3ds.md#reading-the-citra-family)).
- **Step 2 breaks Three Houses tracking in a game test:** revert to the previous release branch state; the steps are
  small, behaviour-preserving pull requests so one can be taken back on its own.
- **Network exposure for step 4 isn't approved:** build the [mobile](mobile.md) plan's option 3 instead, a read-only
  run viewer that opens an exported file, which needs no server reachable from other devices.

## What decides a change of order

- Players asking for a game, in issues or discussions, moves it up.
- An emulator dropping memory access (a core's read command removed, fastmem changed) moves its games down until
  there is another way in.
- A community memory map appearing for a game cuts that game's probe and moves it up.

## What the maintenance loop can do alone

- Plans and their research (these files).
- Step 2's behaviour-preserving refactors, once approved, with tests.
- The phone companion, once approved, tested in a browser at phone width.

## What needs the maintainer

- Owning and dumping each game, and game tests on the running game for every reader.
- Each game's approval, and the decision on network exposure for the companion.
- Naming each version.
