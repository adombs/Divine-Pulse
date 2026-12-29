# Many games: the architecture

How Divine Pulse grows from Three Houses plus a detected Awakening into a companion for many Fire Emblem games across
consoles. Built on what `release/2.0.0` already has (issue #352, stages 1 and 2).

## Where 2.0.0 stands

| Piece | Today (`release/2.0.0`) | Limit for many games |
|---|---|---|
| Game list | `domain/games.py`: `GAMES`, a `Game` with `id`, `console`, `support` ("full" or "detect") and window-title names. `GameId = Literal["fe3h", "fea"]`, `Console = Literal["switch", "3ds"]` | Each new game or console edits two literals and the tuple: fine for a handful, but nothing says what a game *provides* |
| Finding a running game | `infrastructure/running_games.py` matches executable names (`EmulatorProgram`, `CITRA_FAMILY`) and window titles | Works for any emulator that names the game in its title. RetroArch and mGBA show the ROM's file name, which may not |
| Reading memory | `system/memory.py` (`ProcessMemory`, `search`, `open_process`, one module per OS) is game-free. `gamemem/emulators.py`'s `MemoryLayout` protocol is Switch-shaped (main program, heap, arena) | Older consoles have fixed address maps, not a main program to find; the protocol needs a console-level form |
| Readers | `gamemem/readers.py`: `READERS` names Switch readers (`eden`, `ryujinx`, `recomp`) for the `memory_reader` setting | One setting for one game; a run on another game needs its own reader |
| Runs | `Run.game: GameId = "fe3h"` (`domain/runs.py`); old runs read as Three Houses | Good: this is the key the rest hangs on |
| Units | `Unit.game_id: int` is the character's index in the game's roster | Means "character id in this run's game": fine as long as every lookup also knows the run's game |
| Reference data | `backend/app/data/*.json`, `reference/` and the imported game files are Three Houses' | Need a folder per game |
| Pages | Stage 2 added `frontend/src/games.ts`: `GAME_FEATURES` (`ebst`, `battalions`, `routes` per game) and `featuresOf(run)`, used by the Roster (`Dashboard.tsx`) and Export Team | The list lives only in the frontend and covers three features; every other page still draws Three Houses' sections for any run |

## Where Three Houses is assumed today

Measured on `release/2.0.0` (commit `aba96c7`) by searching for Three Houses' own words (`fe3h`, crest, battalion,
gambit, charm, house, monastery, Byleth). Counts are matching lines, so they show where the work is, not its exact size.

| Area | Files with the most matches | What it means |
|---|---|---|
| Memory reading | `gamemem/fe3h.py` (895 lines, 58 matches), `combat.py` (676, 27), `units.py` (26), `battle.py`, `history.py`, `pairing.py` | Already the per-game layer in all but name: these become Three Houses' `GameReader` as they are |
| Polling | `infrastructure/polling.py` (1,065 lines) imports ten names from `gamemem.fe3h` directly (`decode_roster`, `decode_dead`, `save_fingerprint`, `ROSTER_SIZE`, ...) | The one core module that reaches into the game: the hardest part of step 1 |
| Domain | `domain/battle.py` (22; `WEAPONS = range(10, 510)` is Three Houses' item ID range), `battalions.py`, `routes.py`, `combat.py` (comments point at `fe3h` decoders) | `battalions.py` and `routes.py` are Three Houses only and move under its module; `battle.py`'s item ranges come from the game's reference tables instead |
| Game files | `gamefiles/extract/exe_tables.py` (42), `data.py` (38), `icons.py`, `text.py` | Three Houses' import, all of it; it stays as that game's importer |
| Saves | `infrastructure/save_backups.py` (14) knows Three Houses' save folder and title ID | One save location per game and emulator |
| Frontend | `components/character/Battalion.tsx` (68), `reference/gameData.ts` (53), `CharactersPage.tsx` (53), `ArchivePage.tsx`, `api.ts`, `reference/types.ts`, `UnitPopup.tsx`, `portraits.ts` | The Archive and the unit card are Three Houses' reference pages; a run on another game needs its own reference pages or none, not these with blanks |

`domain/` and `application/` name a game only in `games.py`, `runs.py` (`game: GameId = "fe3h"`, the default for old
runs) and `create_run`'s default: the domain already reasons in `Reading`s (`domain/readings.py`, 50 lines), which is
why tracking, deaths and membership can stay game-free.

## The boundary

One interface per game, registered next to `GAMES`, so the core never names a game:

```python
class GameModule(Protocol):
    game: Game                      # id, name, console, support
    capabilities: frozenset[str]    # "roster", "battles", "map", "supports", "battalions", "routes", "pair_up", ...
    stat_keys: tuple[str, ...]      # FE3H: hp str mag dex spd lck def res cha; GBA: hp str skl spd lck def res con mov
    def reader(self, program: RunningProgram) -> GameReader | None: ...
    def reference(self) -> ReferenceTables: ...   # names, classes, items, growths for this game
```

- **`GameReader`** turns memory into the same `Reading`s the domain already uses (`domain/readings.py`), so tracking,
  history, deaths and membership (`domain/handlers.py`, `deaths.py`, `membership.py`) stay game-free.
- **`capabilities`** go to the frontend with the run, and pages show or hide sections by capability instead of by game.
  Stage 2's `GAME_FEATURES` in `games.ts` is the frontend half of this already: the backend sends the list with the run
  summary, and `featuresOf(run)` reads it from there instead of from its own table, so a new game is added in one place.
- **`stat_keys`** replace the fixed FE3H stat set where stats are listed. Charm (`cha`) is Three Houses only;
  constitution and move are GBA, DS and 3DS stats.

## Consoles, not emulators

Readers depend on the console's memory map, and the emulator only says where that map is in the host process. Split
`MemoryLayout` into two levels:

| Level | Answers | Examples |
|---|---|---|
| `ConsoleMemory` | "Give me `n` bytes at console address `a`" | GBA: EWRAM at `0x02000000` (256 KiB), IWRAM at `0x03000000`. DS: main RAM at `0x02000000` (4 MiB). 3DS: FCRAM. Switch: today's `Fastmem` and Ryujinx layouts |
| `EmulatorLocator` | Where that console memory sits inside one emulator's process | Find the 256 KiB EWRAM block in mGBA by a known header; Citra's FCRAM mapping; Eden's fastmem arena |

A game reader then reads console addresses only, and one locator per emulator serves every game on that console. A
new emulator for a console that is already supported lights up every game on it.

Some emulators offer a supported way in that avoids scanning their memory: mGBA's scripting and GDB stub, RetroArch's
network commands, Citra's scripting RPC, Dolphin's memory engine. A locator may use one where it exists (verify each
first), with the process scan as the fallback.

## Reference data per game

`reference/<game id>/` and `backend/app/data/<game id>/`, with a schema shared where the concepts match (characters,
classes, items, growths) and per-game files where they don't (battalions, emblem rings, pair-up). Imported files stay
the player's own and are never committed. For GBA and DS games, community-documented tables may be enough to ship
reference data without an import; check each source's licence before using any.

## Saved data

`Run.game` is already the switch. Two more steps keep saved data safe:

1. Unit `game_id` and every reference key are read through the run's game, never on their own.
2. A schema bump only when a game adds data Three Houses runs don't have (pair-up partners, rings); old runs keep
   reading as before. Backups and rollbacks stay per run.

## Keeping the boundary

`backend/architecture.py` (run by `tests/test_architecture.py`) already stops `domain` and `application` importing
infrastructure. Two more rules there keep the per-game layer from leaking back once it exists:

1. Only a game's own package (say `games/fe3h/`) imports that game's reader modules. Today that would flag
   `infrastructure/polling.py`'s `from ..gamemem.fe3h import ...`, which is the point: step 1 is done when it passes.
2. Outside `domain/games.py`, `games/<id>/` and tests, no module names a game id as a string literal. A short allowlist
   covers `runs.py`'s default for old runs.

The frontend gets the same check as a script beside its other tests: no `"fe3h"` outside `games.ts`, `api.ts` and the
Three Houses reference pages.

## Step 1 on `release/1.6.0`

The inventory above was measured on `release/2.0.0`, which doesn't have 1.6.0's work yet. On `release/1.6.0`, #537's
first step (#545) moved battle samples out of the scanner, so `polling.py` is 742 lines and
`infrastructure/battle_scanning.py` holds the other 369. That changes step 1's shape: three infrastructure modules now
reach into `gamemem.fe3h`, not one.

| Module | Names it imports from `gamemem.fe3h` | What it does with them | Becomes |
|---|---|---|---|
| `polling.py` | `GameMemory`, `GameMemoryError`, `Snapshot`, `ROSTER_SIZE`, `decode_roster`, `decode_dead`, `decode_player_name`, `decode_player_birthday`, `save_fingerprint` | Opens the game, takes a snapshot each tick, checks the roster's length, decodes units, the dead and the player, fingerprints the save | `GameReader.snapshot()`, plus `units()`, `dead()`, `player()` and `save_fingerprint()` on what it returns; the length check moves inside the reader |
| `battle_scanning.py` | `Snapshot`, `decode_roster`, `decode_player_name`, `EQUIPPED_WEAPON` | Builds a battle sample: who is on the map, whose weapon is equipped | The same snapshot methods; "equipped" becomes a field the reader fills, so the item-slot constant stays in Three Houses' module |
| `runtime_services.py` | `GameMemory`, `GameMemoryError`, `decode_roster` | Settings' "test the connection": opens the game and counts units | `GameModule.reader(...)` and `len(snapshot.units())`; the error type becomes one game-free `GameReadError` |

So the protocol's first cut is small: one `snapshot()` that raises a game-free error, and five reads on the snapshot.
Everything else these modules use (`gamemem.units`, `gamemem.battle`, `gamemem.recorder`) is already Three Houses'
reader code and moves behind the same object.

What this means for the order:

- Step 1 is easier on 1.6.0 than the table above says: `polling.py` is a third smaller, and the battle half already
  sits in its own module with four game names.
- #537's later steps (battle filing and the roster's save handling out of `polling.py`) and step 1 touch the same
  lines. Doing them in either order works, but not at once; if the maintainer keeps #537, finish it first, since each
  split leaves fewer places for the boundary to cut.
- `release/2.0.0` should take 1.6.0 in before step 1 starts there, or step 1 would be written against the older,
  larger file.

## Steps

Each a small, behaviour-preserving pull request; Three Houses players see no change until a new game ships. Sizes are
from the inventory above.

| Step | Change | Size |
|---|---|---|
| 1 | `GameModule` protocol, with Three Houses' existing code behind it; `polling.py`, `battle_scanning.py` and `runtime_services.py` stop importing `gamemem.fe3h` ([on 1.6.0](#step-1-on-release160)); the first boundary rule | Medium: smaller since #545 |
| 2 | Capabilities sent with the run; `GAME_FEATURES` reads them; the remaining pages (unit card, battle popups, Archive) check them | Small backend, medium frontend |
| 3 | `ConsoleMemory` and `EmulatorLocator`; Eden, Ryujinx and Recomp become Switch locators (`gamemem/emulators.py`, `ryujinx.py`, `recomp.py`: under 300 lines together). `ConsoleMemory` takes a socket backend as well as a process scan, since GBA's best ways in are mGBA's scripting and RetroArch's network commands ([GBA](gba.md#how-a-gba-emulator-fits-todays-reader)) | Medium |
| 4 | Stat keys per game in Roster, Export Team and charts; with them the skill or weapon-rank keys and the rank list (`reference/types.ts` `SKILL_KEYS`, `reference/weaponRanks.ts`), which GBA, DS and the Tellius games all need ([GBA](gba.md#per-game-unit-shape), [DS](ds.md#per-game-unit-shape)) | Medium |
| 5 | Reference data folders per game; `domain/battle.py`'s item ID ranges come from them | Medium |
| 6 | The `memory_reader` setting becomes per console; save backup locations per game | Small |
| 7 | The second boundary rule and the frontend check | Small |

## Risks

- Moving Three Houses behind an interface touches tracking and polling (`infrastructure/polling.py` is the largest
  file): every step needs the existing tests green and a game test before release.
- A boundary designed before a second game is read for real is a guess. Do step 1 only once Awakening's reader
  (#352 stage 3) exists, and shape the protocol from the two.
