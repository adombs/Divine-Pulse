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

A game reader then reads console addresses only (nearly: [step 3](#step-3-in-detail-console-memory-and-locators) says
where the Switch is different), and one locator per emulator serves every game on that console. A new emulator for a
console that is already supported lights up every game on it.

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

## Step 2 in detail: capabilities

Step 2 decides what a run on another game *doesn't* show. Measured on `release/1.6.0`; `games.ts` and `Run.game` are on
`release/2.0.0` only, so the step starts once 2.0.0 has taken 1.6.0 in.

### Where the features stop today

`GAME_FEATURES` has three flags and two readers: `Dashboard.tsx` (the eBST column, comparison and card setup, and the
card's battalion) and `TeamExport.tsx`. Files under `frontend/src` that name each Three Houses idea show how much is
still drawn for any run:

| Idea | Files | Lines | Where most of it is |
|---|---|---|---|
| Battalions | 48 | 441 | `character/Battalion.tsx`, `ArchivePage.tsx`, `battalionHistory.ts` |
| Gambits | 27 | 196 | `GambitsTab.tsx`, `character/Battalion.tsx` |
| Crests | 41 | 241 | `CharactersPage.tsx`, `battle/UnitPopup.tsx` |
| Divine Pulse | 59 | 214 | `chronicle.ts`, `replay.tsx`, `LogTab.tsx` |
| Combat arts | 31 | 70 | `reference/icons.tsx`, `battle/parts.tsx`, `api.ts` |
| Adjutants | 13 | 26 | `battle/marks.tsx`, `UnitStatus.tsx` |
| eBST | 21 | 105 | `Dashboard.tsx`, `settings/EbstSection.tsx` |

These are matches by word, so a mention in a comment counts too. "Route" is left out: the word also names the app's own
addresses (`routes.ts`).

### The list

A capability is something a player can see, named for what it is rather than for a game. The first set, with what each
one hides when a game lacks it:

| Capability | Hidden without it |
|---|---|
| `ebst` | The Roster's column and comparison, the card's setup, Settings → eBST |
| `battalions` | The card's and the battle popup's battalion, the Archive's Battalions and Gambits, History's Battalions |
| `crests` | The Archive's Crests, the Crest fact on characters and in the battle popup |
| `routes` | The run's route, Recruitment's route rules, route locks on Supports |
| `rewind` | Divine Pulse in the log, the replay's undone branches, the Chronicle and achievements that count it |
| `combat_arts` | The card's and the Planner's arts, the Archive's Combat Arts |
| `adjutants` | The adjutant mark on the map and in the unit's status |
| `skill_ranks` | The Planner's skill targets, rank filters, skill progress since the last battle |
| `supports` | The Supports page, the Planner's supports |
| `recruitment` | The Roster's Recruitment window |

`rewind` is the one to name with care. Echoes' Turnwheel does the same job, so the capability says that turns can be
taken back and the game's own word for it comes from its reference data ([3DS](3ds.md)).

`roster`, `battles` and `map` are different: they say what the *reader* can do so far. Awakening's roster arrives a
stage before its battles, so History and Battle need a "not read yet" state for that game, not a hidden page.

### Sent by the backend

1. `Game` (`domain/games.py`) gains `capabilities: frozenset[str]`, and `RunSummary` carries them as a sorted list.
   `create_run` and `get_run` in `operations.py` each build a `RunSummary` by hand, so both must set it.
2. `featuresOf(run)` reads that list. `GAME_FEATURES` goes.
3. **An unknown game shows less, not more.** Today `featuresOf` treats a game this build doesn't know as Three Houses,
   which would draw battalions and crests over another game's units. Only a run with no `game` at all (one from before
   2.0) should be Three Houses.

### Hiding a page takes more than its link

For whole pages, half of this exists. `App.tsx` keeps one list of the pages that can be opened now (`pages`), gives it to
the sidebar and the `g` shortcuts, and sends an address outside it back to Home. A capability filters that same list.
What the list doesn't cover is anything smaller than a page:

| Way in | Where | Knows about closed pages today |
|---|---|---|
| The sidebar, keyboard shortcuts | `App.tsx` `pages` | Yes |
| An address: a link, a bookmark, Back, reopening where you left off | `routes.ts` `fromHash`, `App.tsx`, `resume.ts` | Pages only, not a tab or a Roster window |
| Quick search | `quickSearch.ts` | Pages only; `ROSTER_WINDOWS`, `SETTINGS_SECTIONS` and Archive entries are listed whole |
| The Roster's More menu | `RosterMore.tsx` `FOLDED_WINDOWS` | No |
| The Archive's tabs | `ArchivePage.tsx` `TABS` | No |

So the rule becomes one pure function beside `routes.ts`, `reachable(route, capabilities)`, that looks at the tab as well
as the page, and every way in asks it. A closed tab or window falls back to its own page, a closed page to Home, as now.

The Archive and Supports read reference data, not the run. Until reference data is per game (step 5), a run on another
game should not show them at all: their entries would be Three Houses' characters and items beside another game's
units.

### Three pull requests

| # | Change | Tests | Size |
|---|---|---|---|
| 1 | The list on `Game`, sent with the run, read by `featuresOf`; an unknown game shows less | Every game's capabilities are known names; both `RunSummary` paths carry them; a run without `game` is Three Houses | Small |
| 2 | `reachable`, asked by every way in | One table of page, tab and window × capability, run against each way in | Medium |
| 3 | The sections inside pages: unit card, battle popup, Planner, History, Archive tabs | A made-up game with no capabilities renders each page with no Three Houses word on it | Medium |

The test in the third is the one that lasts: it finds a section somebody adds later without a check. It needs only
synthetic units, and Three Houses' own pages must render exactly as before.

### What it doesn't cover

Stat keys, skill keys and rank letters stay fixed until step 4. `Unit.displayed` is a `Record<ValueKey, number>` with
Three Houses' ten values, so a game with other stats can't fill it whatever its capabilities say.

## Step 3 in detail: console memory and locators

Step 3 separates "what the console's memory holds" from "where this emulator keeps it". Measured on `release/1.6.0`,
where three layouts already share one reader: `Fastmem` (Eden), `GuestRam` (Ryujinx and its forks) and `Native` (FE3H
Recomp).

### Three ways the reader finds things

`gamemem/fe3h.py` never holds a console address on its own. It holds host addresses, reached in three ways:

| How | What for | What it needs of the emulator |
|---|---|---|
| A fixed distance from the main program | The roster, the battle's turn, phase and map, the fog and danger flags | Where the main program starts (`main_candidates`) |
| A search for a marker | The units' battle copies | Which memory to search (`heap_regions`), and that a place found can be read again later |
| A pointer the game wrote | The battle history's list, the danger marks | The host address of a game address (`_switch_host`) |

"Readers use console addresses only", as [above](#consoles-not-emulators), is right for the first and third but not
the second. On Ryujinx a search finds a *physical* place in the Switch's RAM, while the game's pointers are *virtual*,
and nothing tells the tracker how one maps to the other: `locate` finds each 2 MiB block by trying places until the
bytes look right. So a search can't promise a console address there.

### The interface this asks for

| Method | Answers | Eden, Recomp | Ryujinx | A console with a fixed map (GBA, DS) |
|---|---|---|---|---|
| `read(place, size)` | Bytes at a place, or None | Host read | Host read | The address in the block, or a socket request |
| `search(pattern, alignment)` | Places a pattern starts | Search of the game's regions | Search of the RAM block | Search of one small block |
| `follow(pointer, size, check)` | The place a game's pointer leads to, or None | One offset for all of it | `locate`, remembered per block | The pointer itself |

A **place** is whatever `read` takes: the reader keeps it and hands it back, and never does arithmetic between two
places from different calls to `follow`. Distances *within* one structure stay ordinary additions. `check` is needed
on Ryujinx only, but the game reader has to supply it either way, since only it knows what an entry looks like.

What doesn't belong in it: byte order (a decoder's business: the Tellius games are big-endian, their emulator isn't
the reason) and anything named after a game.

### What has to move

- **The main program is a Switch idea.** `_find_main` searches for its header and checks the build ID. It becomes the
  Switch's own way to answer "which game is this, and where does it start"; a GBA or DS game answers from its
  cartridge header, a 3DS game from its title.
- **Six hooks aren't in the protocols.** `MemoryLayout` lists four methods, but the reader also uses a layout's
  `paged`, `locate` and `hidden`, and a process's `describe`, `hidden_regions` and own `search`, most of them through
  `getattr`. A new locator that misses or misspells one fails quietly. They become part of the two protocols, each
  with a default.
- **`_paged()` goes.** Both places that ask it (`_switch_host`, `_find_arena`) are the difference `follow` hides, and
  with them `fe3h.py`'s two imports from `ryujinx.py`.
- **What Ryujinx's layout remembers belongs to one connection.** `GuestRam` keeps each process's RAM block by process
  ID and nothing calls its `forget`. A console memory made when the game is found, and dropped when it closes, needs
  no such list.
- **Battle recordings keep a host address** (`capture_battle`'s `pool_base`). `gamemem/analysis.py` adds offsets to it
  to recognise the same record from one frame to the next, so it only has to mean the same place for as long as one
  connection lasts. A place that is a plain number does that; older recordings stay readable.

### Reading over a socket

mGBA's scripting and RetroArch's network commands answer one request at a time, so three rules keep them usable:

1. The reader asks for whole structures (the unit table, the chapter's data), never field by field. `fe3h.py` reads
   the battle's globals in about a dozen small reads, which is fine in a process and slow over a socket.
2. `read` returning None means "not now", as today; a connection that closes raises, so the tracker looks for the game
   again.
3. `search` reads the block once and searches the copy. For a GBA's 256 KiB that is one or two requests; it isn't
   meant for a 3DS's or Switch's memory.

### Three pull requests

| # | Change | Tests | Size |
|---|---|---|---|
| 1 | The hooks join `MemoryLayout`, with defaults; `getattr` goes. Nothing moves | The three layouts' own tests, unchanged; a layout with only the required methods connects | Small |
| 2 | A console memory made per connection, with `read`, `search` and `follow`; `fe3h.py` uses it and stops importing `ryujinx.py` | `test_gamemem.py`, `test_ryujinx_reader.py`, `test_recomp_reader.py` and `test_memory_linux.py` pass with only their setup changed; a game test on Eden | Medium |
| 3 | A socket-backed console memory, with a made-up server in the tests | Reads, a refused read, a dropped connection, a slow answer | Small; lands with the first console that needs it |

The first is worth doing on `release/1.6.0` whatever happens with other games, through an ordinary proposal: it turns
a missing hook into an error a type check finds. The second waits for step 1, because both change how `GameMemory` is
opened. The third waits for [GBA's first spike](gba.md#stage-0-a-time-boxed-spike), which decides whether a socket is
the way in at all.

### What could go wrong

- **Speed.** Three Houses is read every poll, and a battle reads its whole history. `follow` must stay a dictionary
  lookup once a block is known, as `_switch_host` is now. Time a long battle before and after.
- **Ryujinx can't be tried here** without the maintainer running it; its tests use a made-up RAM block. The second
  pull request should keep `locate`'s code as it is and only move who calls it.

## Step 4 in detail: stats, skills and ranks

Step 2 hides what a game lacks. Step 4 lets a game bring its own: other stats, other skills, other rank letters.
Measured on `release/1.6.0`.

### Where the lists are fixed

| List | Backend | Frontend |
|---|---|---|
| Stats and the values on screen | `domain/units.py` `STAT_KEYS`, `VALUE_KEYS` (five modules use them); `ValueKey` types `Unit.displayed` | Declared three times: `api.ts` (8 stats), `reference/types.ts` and `growthLuck.ts` (9, with HP) |
| The order in memory | `gamemem/fe3h.py` `STAT_ORDER` | None. Already the game's own |
| Skills | `domain/units.py` `SkillKey`, 11 names | Declared twice: `reference/types.ts`, `reference/gameData.ts`; `SKILL_LABEL` in 13 files |
| Rank letters | `SkillRank` | `reference/weaponRanks.ts` `WEAPON_RANKS`, 12 letters, in 8 files |
| eBST's parts | `domain/ebst.py` `OtherKey`, `MultiplierKey` | `ebst.ts` |

The frontend's repeated lists come first: one declaration of each, in one module, is worth doing whatever happens with
other games, and it needs nobody's approval of a new game.

### What a game says about itself

A game's module lists its values in the order a player reads them, each with a key, a short label, a full name and
whether it is one of the stats that grow. Skills are a list of the same kind, and ranks a list from lowest to highest.
They are sent once per game, not with each unit.

Keys are shared where the meaning is: `str` is Strength in every game, so growth, luck and comparison code works
unchanged. A game whose stat means something else gets a new key. The older games' Skill is what Three Houses calls
Dexterity, so it keeps `dex` and brings its own label.

### What this does to saved runs

`Unit.displayed` is a dictionary, so a run can leave a stat out, and Three Houses runs keep reading as they are. Two
places have to change first:

- `Unit.displayed` starts with every value at 0, so a stat the game doesn't have would be saved and shown as 0.
- `Unit.displayed`, `Unit.skills` and a plan's skills are typed by `ValueKey` and `SkillKey`: a run with another game's
  stat or skill would fail to load, not just show it badly. The check moves to the game's own list, made where the run's game is known.

An older version of the app can't open a run with other keys. It should say the run needs a newer version
rather than call it damaged; what it says today has to be checked first.

### eBST stays with Three Houses

Its parts are Three Houses' stats and its weights were chosen for them. It is behind the `ebst` capability already, so
step 4 leaves it alone. Another game's own version of it would be its own proposal.

### Three pull requests

| # | Change | Tests | Size |
|---|---|---|---|
| 1 | One declaration of each list in the frontend | `test_frontend_parity.py` compares them with the backend's | Small |
| 2 | The game's lists on `Game`, sent once; the backend checks a run's stats and skills against its own game | A made-up game with two stats and one skill saves, loads and exports; a Three Houses run's file is byte for byte the same | Medium |
| 3 | The Roster's columns, Compare units, charts, Export Team and the Planner draw from the lists | The made-up game shows its own columns and no others; Three Houses' pages are unchanged | Medium |

The first can be done on `release/1.6.0` now, through an ordinary proposal. The other two wait for step 2.

## Steps

Each a small, behaviour-preserving pull request; Three Houses players see no change until a new game ships. Sizes are
from the inventory above.

| Step | Change | Size |
|---|---|---|
| 1 | `GameModule` protocol, with Three Houses' existing code behind it; `polling.py`, `battle_scanning.py` and `runtime_services.py` stop importing `gamemem.fe3h` ([on 1.6.0](#step-1-on-release160)); the first boundary rule | Medium: smaller since #545 |
| 2 | Capabilities sent with the run; `GAME_FEATURES` reads them; the remaining pages (unit card, battle popups, Archive) check them ([in detail](#step-2-in-detail-capabilities)) | Small backend, medium frontend |
| 3 | `ConsoleMemory` and `EmulatorLocator`; Eden, Ryujinx and Recomp become Switch locators (`gamemem/emulators.py`, `ryujinx.py`, `recomp.py`: under 300 lines together). `ConsoleMemory` takes a socket backend as well as a process scan, since GBA's best ways in are mGBA's scripting and RetroArch's network commands ([GBA](gba.md#how-a-gba-emulator-fits-todays-reader); [in detail](#step-3-in-detail-console-memory-and-locators)) | Medium |
| 4 | Stat keys per game in Roster, Export Team and charts; with them the skill or weapon-rank keys and the rank list (`reference/types.ts` `SKILL_KEYS`, `reference/weaponRanks.ts`), which GBA, DS and the Tellius games all need ([GBA](gba.md#per-game-unit-shape), [DS](ds.md#per-game-unit-shape); [in detail](#step-4-in-detail-stats-skills-and-ranks)) | Medium |
| 5 | Reference data folders per game; `domain/battle.py`'s item ID ranges come from them | Medium |
| 6 | The `memory_reader` setting becomes per console; save backup locations per game | Small |
| 7 | The second boundary rule and the frontend check | Small |

## Risks

- Moving Three Houses behind an interface touches tracking and polling (`infrastructure/polling.py` is the largest
  file): every step needs the existing tests green and a game test before release.
- A boundary designed before a second game is read for real is a guess. Do step 1 only once Awakening's reader
  (#352 stage 3) exists, and shape the protocol from the two.
