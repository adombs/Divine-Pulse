# Plans

Where Divine Pulse could go after 2.0.0. Plans, not commitments: nothing here is built because it is written down.
Support for another game or platform needs the maintainer's approval of its own issue
([the loop's rules](../agent-loop.md#approval)).

Statements about this repository come from the code (the branch is named where it matters). Statements about other
games and emulators are general knowledge that nobody has checked against a copy or a running program here; each
plan says what to verify first.

| Plan | What it covers |
|---|---|
| [Many games: the architecture](many-games-architecture.md) | How the per-game layer that 2.0.0 started grows to host many games |
| [Games and emulators by console](games-and-emulators.md) | Every Fire Emblem game on GBA, DS, 3DS, Switch and Switch 2, the emulators each runs on, how each could be read, and how a reader tells which game and build is running |
| [Game files for many games](game-files.md) | The game-file importer, its imported tables and the Archive: what is already game-free, one folder and one importer per game, and what each console's files need |
| [GBA](gba.md) | The Binding Blade, The Blazing Blade and The Sacred Stones on mGBA, RetroArch and NanoBoyAdvance: socket and scan readers against today's emulator interface, unit shape, ROM tables, tests and a first spike |
| [DS](ds.md) | Shadow Dragon and New Mystery of the Emblem on melonDS and DeSmuME: finding main RAM by the header copy, Casual mode, stages |
| [3DS](3ds.md) | Awakening, Fates and Echoes on the Citra family: what each asks of the app (pair-up, children, the Turnwheel), capabilities, reading FCRAM, order |
| [GameCube and Wii](dolphin.md) | Path of Radiance and Radiant Dawn on Dolphin: the locator against today's interface, big-endian decoders, unit shape, reading discs without a new dependency, tests and a first spike |
| [Switch](switch.md) | Engage, Three Hopes and Warriors on Eden and the Ryujinx family: what is already game-free, telling games apart by build ID, real hardware, order |
| [Switch 2](switch-2.md) | Fortune's Weave and Switch games on a Switch 2: nothing to read yet, what could work without memory access, and what to add when an emulator appears |
| [Mobile](mobile.md) | Divine Pulse on a phone or tablet: a companion view first (pairing, the live stream, phone layouts, stages), then what else is possible |
| [Testing many games](testing.md) | How tests work for Three Houses today (synthetic data, stand-in emulators, captures) and what each new game needs, with shared checks every game passes |
| [Build order](build-order.md) | The order to build all of this in, with size and risk |

[Supporting other Fire Emblem games](../other-games.md) is the earlier, single-game version of this; these plans
extend it to every console.
