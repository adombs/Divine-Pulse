# Game files for many games

How the game-file importer, the imported tables and the Archive would serve more than one game. The
[architecture plan](many-games-architecture.md#reference-data-per-game) says reference data needs a folder per game;
this plan says what that means for the import itself, which today is Three Houses' from end to end. Statements about the
code are from `release/1.6.0`. Statements about other games' files are general knowledge, unchecked against a copy.

## Where it stands

| Layer | Today | Three Houses only? |
|---|---|---|
| Finding the dump | `gamefiles/dump.py` knows one base title (`BASE_TITLE = "010055D009F78000"`), its update and six DLC titles, and identifies the DLC by content hashes | Yes: the title IDs and hashes |
| Unpacking | `infrastructure/nsp_extractor.py` (vendored NSP Unpacker) and NSTool, with `prod.keys` | Switch only, game-free: any NSP unpacks the same way |
| The archive | `gamefiles/archive.py`: `DATA0.bin`/`DATA1.bin`, patch folders, the zlib-chunk container | Koei Tecmo's format: Three Hopes probably shares it, Engage does not |
| Tables | `gamefiles/tables.py`: the `fixed_*.bin` section layout; `Context.table("fixed_persondata.bin", 0)` | Yes |
| Text | `gamefiles/msgdata.py`, `Context.text(language)` with `ENGLISH = "ENG_U"` | Yes |
| Executable | `gamefiles/nso.py` and the offsets in `extract/exe_tables.py` (icon rectangles at `main+0xD52D60`, sprite selectors at `main+0x5D2A20` and `main+0x5D9B10`) | Yes, and tied to update 1.2.0 |
| Families | `extract/__init__.py`: `FAMILIES = ("exe_tables", "text", "data", "portraits", "icons", "map", "music")`, each `extract(ctx)` writing through `ctx.out` | The list is generic; every module behind it is Three Houses' |
| Output and manifest | `game-assets/` (or `DIVINE_PULSE_GAME_ASSETS`), one `manifest.json` with `files`, `dump`, `format` and `families` | One folder, so one game |
| Checking an import | `gamefiles/verify.py`: every manifest file present, undamaged and readable | Game-free |
| Using the tables | `infrastructure/game_tables.py` turns `data/*.json` into the memory reader's tables (`weapons`, `spells`, `combat_arts`, `battalions`, gambits, maps, terrain) | The shape is Three Houses' |
| Settings and routes | `/game-assets/status`, `scan`, `import`, `verify` and the pickers in `api.ts`; the Game files section | One game's status |

So three pieces are already game-free (unpacking, the output writer, checking) and the rest is Three Houses' importer.
That matches the architecture plan's table: the importer stays as Three Houses' and other games get their own.

## The change

1. **One folder per game.** `game-assets/<game id>/`, each with its own `manifest.json`. Existing installs keep working
   by reading `game-assets/manifest.json` as `fe3h` until the next import moves it; nothing is deleted. `GameAssets`
   takes the game id, and `game_tables.generation()` includes it so cached tables never mix games.
2. **An importer per game.** Move `dump.py`'s title list, `archive.py`, `tables.py`, `msgdata.py`, `nso.py` and `extract/`
   under `gamefiles/fe3h/`. What stays shared is a small interface: `identify(folder) -> Dump | None`,
   `families() -> tuple[str, ...]`, `extract(ctx, family)`, and the shared `Output` and `verify`. The Game files section
   lists one row per game the app supports, each with its own status and import.
3. **Shared table shapes where the concepts match.** `game_tables.py` builds one dictionary today. Split it into the parts
   every game has (characters, classes, items with might, hit, crit and range, growths, maps) and per-game extras
   (battalions and gambits here; pair-up and children on 3DS; emblem rings in Engage). The memory reader and the
   Archive ask for the shared part by name and for extras only when the game declares them.
4. **The Archive by capability.** A run on another game shows the Archive pages its game has data for, and hides the
   rest instead of showing Three Houses' pages with blanks.

Steps 1 and 2 can land before a second game exists: they are moves with the same tests passing. Steps 3 and 4 need the
second game's tables to be worth doing.

## Step 1 in detail: every place the folder is named

Checked on `release/1.6.0` in December 2026. The single `game-assets/` folder is assumed in these places, and each needs
the game id:

| Where | What it assumes today | With a folder per game |
|---|---|---|
| `infrastructure/paths.py` `default_game_assets_dir` | `DIVINE_PULSE_GAME_ASSETS`, else `<data>/game-assets` (installed) or `<repo>/game-assets` (source) | The same root, now the parent of one folder per game; the override keeps naming the root |
| `infrastructure/game_assets.py` `GameAssets(root)` | One root, one `manifest.json`, one cache and one `data_stamp` | One `GameAssets` per game, made on demand and kept by game id; `root / game` is its folder |
| `main.py` `GET /game-assets/{path}` | Serves a file only if one manifest lists it, with its SHA-256 as the ETag | `GET /game-assets/{game}/{path}`; the old form answers for `fe3h` so pages already open keep their pictures |
| `frontend/src/gameAssets.ts` | Builds `/game-assets/<rel>` and fetches `/api/game-assets/status` once | Takes the run's game; status per game |
| `interface/api.py` `/game-assets/status`, `scan`, `import`, `import-nsps`, `verify`, `DELETE /game-assets` | One import, one status | A `game` field in each body and answer, `fe3h` when absent, so the current page keeps working |
| `infrastructure/game_assets_import.py` | Stages into `game-assets.importing` beside the root, then swaps it in | Stages into `<root>/<game>.importing`; the swap stays a rename within one folder |
| `infrastructure/installation.py` | The installer asks to keep or delete `<data>/game-assets` | Asks once about the whole root ("your imported game files") |
| `infrastructure/storage_usage.py` | One "Imported game files" row | One row per game |
| `gamefiles/__main__.py` `DEFAULT_OUT` | `<repo>/game-assets` for the command-line import | `<repo>/game-assets/fe3h` |

**Reading an existing install.** If `<root>/manifest.json` exists, the root itself is Three Houses' import: `GameAssets`
for `fe3h` reads it there and no other game's folder may be created until it has moved. Nothing moves on start-up.

**Moving it.** The next Three Houses import (or Verify, when the player asks) moves the old files into `<root>/fe3h/`
with one rename of a staged folder, the same way an import swaps in today: first `<root>/fe3h.importing` gets the files
(a rename of each, on one volume), then `manifest.json` last, then the folder is renamed to `fe3h`. If anything fails
before the manifest moves, the old root still reads as before. A test builds the old layout with
`tests/helpers/fake_import.py`, interrupts the move at each step, and checks the import still reads and verifies.

**Order of pull requests.** (a) `GameAssets` keyed by game with the legacy read, no move, all routes defaulting to
`fe3h`: no visible change. (b) Routes and `gameAssets.ts` take the game. (c) The move on next import, and the installer
and Storage rows. Each is small and keeps every existing test passing.

## Per console

- **Switch (Engage, Three Hopes, Warriors).** The NSP path, `prod.keys` handling and the emulator-folder suggestions are
  reused as they are; only `identify` and the extractors are new. Engage's data is Unity-based (asset bundles and XML-like
  tables, by general knowledge), so nothing below the unpacker carries over. Three Hopes is Koei Tecmo's like Three
  Houses: check whether `DATA0`/`DATA1` and `fixed_*.bin` match before assuming the archive code carries over.
- **3DS (Awakening, Fates, Echoes).** Dumps are decrypted `.3ds` or `.cia` files, or a RomFS folder the emulator
  already unpacked. No keys are needed when the player gives an unpacked RomFS, so start there. The tables are in
  Intelligent Systems' own formats (general knowledge: compressed archives holding binary tables), a new reader.
- **DS and GBA.** The ROM is one file and the tables sit at known addresses in it. An "import" is reading those tables
  from the player's ROM into the same `data/*.json` shape, with no unpacking step. This is the cheapest importer of all,
  and the memory reader may not even need it: names and stats can come from the ROM as it runs.
- **GameCube and Wii.** A disc image needs a reader for its file system ([Dolphin plan](dolphin.md) covers doing it
  without a new dependency); the tables are again Intelligent Systems' formats.

## What players need from it

- Importing stays optional for every game: the memory reader works without it, as it does for Three Houses today.
- One import per game, never one import that overwrites another game's files.
- No game files in the repository or the installer, ever; the per-game folder is in the player's data folder.

## Tests

The importer is already tested with synthetic dumps (`tests/helpers/fake_import.py`, `test_game_tables.py`,
`test_gamefiles_exe_tables.py`). Each new importer gets the same: a fake dump built in the test, never a real file.
Step 1 adds a test that an existing single-folder install is read as `fe3h` and that two games' manifests never mix.

## Size and risk

- Steps 1 and 2: medium, low risk. Mostly moves; the risk is the migration of an existing `game-assets/` folder, which
  must never lose an import.
- Step 3: medium. The shared shape should be drawn from two real games, not guessed from one.
- Step 4: small once runs know their game (architecture plan step 1).
- Each new game's extractors: small (GBA, DS) to large (Engage, 3DS), and each needs a test against the player's own
  files before release.

## Verify first

- Three Hopes' archive layout against `archive.py` and `tables.py`.
- Whether Citra-family emulators keep an unpacked RomFS the app could point at, and where.
- The licence of any community table documentation before using it.
