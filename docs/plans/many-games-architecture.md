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
| Pages | Stage 2 hides what a run's game lacks (eBST, battalions, routes) in Roster and Export Team | Every page needs the same check; a capability list is safer than scattered `game === "fe3h"` |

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
  Stage 2's checks become capability checks.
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

## Steps

Each a small, behaviour-preserving pull request; Three Houses players see no change until a new game ships.

| Step | Change | Size |
|---|---|---|
| 1 | `GameModule` protocol, with Three Houses' existing code behind it | Medium |
| 2 | Capabilities sent with the run; stage 2's page checks become capability checks | Small |
| 3 | `ConsoleMemory` and `EmulatorLocator`; Eden, Ryujinx and Recomp become Switch locators | Medium |
| 4 | Stat keys per game in Roster, Export Team and charts | Medium |
| 5 | Reference data folders per game | Medium |
| 6 | The `memory_reader` setting becomes per console | Small |

## Risks

- Moving Three Houses behind an interface touches tracking and polling (`infrastructure/polling.py` is the largest
  file): every step needs the existing tests green and a game test before release.
- A boundary designed before a second game is read for real is a guess. Do step 1 only once Awakening's reader
  (#352 stage 3) exists, and shape the protocol from the two.
