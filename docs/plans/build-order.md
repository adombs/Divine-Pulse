# Build order

The order to build the plans in, with size and risk. Each line needs its own approved issue. Sizes as in
[other games](../other-games.md#stages): small is days, medium a few weeks, large a month or more.

| # | What | Plan | Size | Needs the game | Risk | Why here |
|---|---|---|---|---|---|---|
| 1 | Awakening's reader and roster (#352 stages 3 and 4) | [games](games-and-emulators.md#3ds) | Large | Yes | Medium | Already approved and started; the second real game shapes everything after it |
| 2 | The per-game boundary | [architecture](many-games-architecture.md) | Large | For regression tests | Medium: touches tracking | Designed from two real games, not one |
| 3 | Fates and Echoes | [games](games-and-emulators.md#3ds) | Medium each | Yes | Low once 1 and 2 exist | Same console, same locator |
| 4 | Phone companion | [mobile](mobile.md) | Medium | No | Medium: network exposure | Helps every game's players at once; independent of 1 to 3 |
| 5 | GBA: FE7, FE8, then FE6 | [games](games-and-emulators.md#gba) | Medium for the first, small after | Yes | Low | Best-documented memory; three games for one locator |
| 6 | Engage | [games](games-and-emulators.md#switch) | Large | Yes | Medium | Reuses the Switch layouts; new mechanics (rings) |
| 7 | DS: FE11, FE12 | [games](games-and-emulators.md#ds) | Medium | Yes | Low | Small memory, fixed map |
| 8 | Dolphin: Path of Radiance, Radiant Dawn | [games](games-and-emulators.md#gamecube-and-wii) | Large | Yes | Medium | New console layer |
| 9 | Three Hopes, Warriors | [games](games-and-emulators.md#switch) | Medium | Yes | Low | Roster only |
| — | Switch 2 | [games](games-and-emulators.md#switch-2) | — | — | — | Waits for a way to read it |

## What the maintenance loop can do alone

- Plans and their research (these files).
- Step 2's behaviour-preserving refactors, once approved, with tests.
- The phone companion, once approved, tested in a browser at phone width.

## What needs the maintainer

- Owning and dumping each game, and game tests on the running game for every reader.
- Each game's approval, and the decision on network exposure for the companion.
