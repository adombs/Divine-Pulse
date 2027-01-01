# Backend HTTP API contracts

The HTTP boundary lives in `backend/app/interface/`: `api.py` defines routes, `inputs.py` validates request bodies,
and `responses.py` shapes response models. `backend/app/main.py` mounts the router. The frontend's manually
maintained TypeScript client and API types are in `frontend/src/api.ts`.

## Contract rules

- Treat the Python request and response models as the server contract. Keep the TypeScript types and client methods
  aligned when a route or payload changes; they are intentionally maintained by hand, not generated.
- Request body models reject unknown fields. Preserve the validation and normalization rules in `inputs.py` when
  changing a field, and keep the UI's corresponding input validation aligned.
- Keep interface concerns in this layer. Business operations belong in `backend/app/application/`; domain models
  must not depend on FastAPI or frontend types.
- Add or update focused tests in `backend/tests/test_api_contracts.py` for observable route, validation, status-code,
  and response-shape changes. Run the backend suite for the complete check.

The [route index](#route-index) lists every route. The route declarations and contract tests are authoritative for
payloads; this guide intentionally does not duplicate every payload schema.

## Route index

Every route the app answers, one line each. `backend/tests/test_api_route_index.py` fails when a route is added,
renamed or removed without changing this table. Payload details are in the sections below, in `inputs.py` and in
`responses.py`.

Common statuses: 404 for an unknown run, unit or battle; 422 for a body that fails validation (request models reject
unknown fields); 409 when a run name is taken.

| Route | What it does |
| --- | --- |
| `GET /api/health` | `{ok, app: "divine-pulse", version}`: a second launch and `tools/smoke_app.py` use it to find a running app |
| `GET /api/about` | `{version, data_dir, desktop, platform}` for Settings → About |
| `GET /api/report` | The problem report (see [Problem report](#problem-report)) |
| `POST /api/about/open-data-folder` | Opens the data folder in the file manager; 500 when the OS can't |
| `GET /api/settings` | The settings |
| `PUT /api/settings` | Changes the settings named in the body and returns them all |
| `GET /api/update` | The update check (see [Update check](#update-check)) |
| `GET /api/events` | The event stream (SSE): `hello` with pending notices first, then every event (`notices` for a damaged save found later), with a keep-alive every 15 s |
| `POST /api/window/show` | Brings the desktop window forward (a second launch uses it); 404 without a window |
| `POST /api/quit` | Quits the app after answering with its `pid`, for the uninstaller's `--quit`; 404 without a window |
| `GET /api/companion` | Phone companion for Settings: `{enabled, listening, address, error, code_active, devices}` (this PC only) |
| `POST /api/companion/code` | A six-digit pairing code that lasts two minutes, `{code, seconds}`; 409 while the companion isn't listening |
| `DELETE /api/companion/devices/{device_id}` | Unpairs a device; 404 if it isn't paired |
| `POST /api/companion/pair` | `{code, name}` from a phone on the local network: `{token}`, or 403 for a wrong or expired code (five wrong codes void it) |
| `GET /api/auto` | The tracker's state and message, the battle it is watching, and a held-back save waiting for "Sync with this Run" |
| `POST /api/auto/sync-save` | Syncs the game save the tracker held back with the active run anyway ("Sync with this Run") |
| `GET /api/memory/check` | `{ok, message}`: reads the roster once now, and says how many units it found or why it couldn't |
| `GET /api/battle` | `{battle}`: the battle in progress, or null |
| `GET /api/storage` | Disk space used by each part of the data folder and each run (Settings → Storage) |
| `GET /api/runs` | `{runs, active_run_id}` |
| `POST /api/runs` | Creates a run (`{name, copy_from?}`) and returns its summary |
| `PATCH /api/runs/{run_id}` | Renames a run |
| `DELETE /api/runs/{run_id}` | Moves a run to Deleted runs and returns `{entry}`, its key there |
| `POST /api/runs/{run_id}/activate` | Makes a run the one the tracker follows |
| `GET /api/runs/deleted` | The runs in Deleted runs |
| `POST /api/runs/deleted/{entry}/restore` | Brings a deleted run back and returns its summary |
| `DELETE /api/runs/deleted/{entry}` | Erases a deleted run for good |
| `GET /api/runs/{run_id}/export` | The run with its battles, as a `divine-pulse-run` file (version 1) |
| `POST /api/runs/import` | Imports a run file (`?name=`, `?overwrite=`); 422 for an unknown format or a battle of another run; 400 when it would overwrite the run whose battle is being recorded |
| `GET /api/backup` | Every run with its battles, as a `divine-pulse-backup` file (version 1): `{runs: [<run export>], skipped: [run names that couldn't be read], builds: [{id, name, plan}]}`. Deleted runs and set-aside battles are left out |
| `POST /api/backup/restore` | Imports each run of a backup as `POST /api/runs/import` does (`?replace=`: a run with the same name is replaced; otherwise it comes in as "<name> (restored)"); `{added, replaced, skipped: [{name, why}], builds: [ids of the builds added]}`, a damaged run skipped rather than failing; 422 for an unknown format |
| `GET /api/runs/{run_id}/units` | The run's units (see [Units](#units)) |
| `PUT /api/runs/{run_id}/units/{key}/ebst` | Sets one unit's eBST setup and returns the unit |
| `PUT /api/runs/{run_id}/units/{key}/plan` | Sets one unit's plan and returns the unit |
| `PUT /api/runs/{run_id}/marks` | Replaces units' Roster marks and returns those units |
| `GET /api/runs/{run_id}/ebst` | The run's default eBST setup |
| `PUT /api/runs/{run_id}/ebst` | Applies an eBST setup to every unit; `{config, previous}`, `previous` for Undo |
| `PUT /api/runs/{run_id}/ebst/restore` | Undo of the above: puts back the default and each unit's setup |
| `GET /api/runs/{run_id}/plans` | `{plans}`: the Planner's plans, by character key |
| `PUT /api/runs/{run_id}/plans/{key}` | Sets one character's plan; 422 when `key` isn't a character's key |
| `GET /api/builds` | `{builds: [{id, name, plan}]}`: the Planner's shelf of builds, by name. A build's `plan` has no supports or notes |
| `POST /api/builds` | Saves a plan as a build (`{name, plan}`) and returns it; 422 when there's nothing in it to keep, 409 when the shelf is full |
| `PUT /api/builds/{build_id}` | Renames or replaces a build, or brings a deleted one back, and returns it |
| `DELETE /api/builds/{build_id}` | Deletes a build |
| `GET /api/runs/{run_id}/ruleset` | `{rules}`: the run's challenge rules |
| `PUT /api/runs/{run_id}/ruleset` | Replaces the rules and returns them |
| `PUT /api/runs/{run_id}/tags` | `{tags}`: replaces the run's tags (at most 6, 24 characters each) and returns them as kept |
| `GET /api/runs/{run_id}/battles` | The run's recorded battles, newest first |
| `GET /api/runs/{run_id}/battles/export` | The run's battles, as a `divine-pulse-battles` file (version 1) |
| `POST /api/runs/{run_id}/battles/import` | Adds battles from such a file; `{added, ids}` |
| `GET /api/runs/{run_id}/battles/duplicates` | See [Duplicate battles](#duplicate-battles) |
| `POST /api/runs/{run_id}/battles/duplicates/resolve` | See [Duplicate battles](#duplicate-battles) |
| `POST /api/runs/{run_id}/battles/restore` | See [Duplicate battles](#duplicate-battles) |
| `POST /api/runs/{run_id}/battles/discard` | See [Duplicate battles](#duplicate-battles) |
| `PUT /api/runs/{run_id}/battles/{battle_id}/bookmarks` | Replaces a battle's bookmarks; `{bookmarks}` |
| `PUT /api/runs/{run_id}/battles/{battle_id}/note` | Sets a battle's note (at most 500 characters; empty clears it); `{note}` |
| `DELETE /api/runs/{run_id}/battles/{battle_id}` | Deletes a recorded battle |
| `GET /api/battles/records` | Every run's finished battles in a few fields, for bests across runs |
| `GET /api/save-backups` | `{sources, folder, game_running, saves}`: the game saves found and their snapshots |
| `POST /api/save-backups/open` | Opens the save backups folder; 500 when the OS can't |
| `POST /api/save-backups/snapshots` | Takes a snapshot of a save (`{save}`); 409 with the reason when it can't |
| `POST /api/save-backups/restore` | Puts a snapshot back (`{save, snapshot}`); 409 while the game runs or the snapshot is gone |
| `POST /api/save-backups/delete` | Deletes a snapshot; 409 with the reason when it can't |
| `POST /api/save-backups/undelete` | Brings a deleted snapshot back; 409 with the reason when it can't |
| `GET /api/game-assets/status` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/scan` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/import` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/import-nsps` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `GET /api/game-assets/suggestions` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/verify` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/pick-folder` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/pick-nsps` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `POST /api/game-assets/pick-keys` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `DELETE /api/game-assets` | See [Game assets](#game-assets-imported-from-the-users-dump) |
| `GET /game-assets/{path}` | See [Game assets](#game-assets-imported-from-the-users-dump) |

Outside the index: FastAPI's own `GET /openapi.json`, `/docs` and `/redoc` (the generated schema and its viewers),
and, when `frontend/dist` exists, `GET /assets/...` and every other `GET` path, which serve the built frontend
(`index.html` for the page's own routes).

## Local access

The server listens on loopback only, and `backend/app/interface/security.py` rejects what a web page in the
player's browser could send it: a `Host` that isn't `127.0.0.1`, `localhost` or `[::1]`, an `Origin` that isn't the
address the request came in on, and (for `/api`, `/game-assets` and any non-GET request) a `Sec-Fetch-Site` from
another site. Programs that send none of those headers pass on `Host` alone. Add tests to
`backend/tests/test_api_security.py` when changing this.

## Units

Each unit in `GET /api/runs/{run_id}/units` carries `death`: null while alive, else `{battle_id, battle_name, scenario,
turn, step, t, by, manual, at}`, where it fell (the battle's "fell" log entry) and whether the user marked it dead by hand
(`battle_id` and the rest null when no fall of it was recorded). Runs saved before this field load with `death` null.
The tracker takes deaths from the game's "Is Dead" roster flag, as `backend/app/domain/deaths.py`
describes.

Each unit also carries `in_army` (whether the game's roster slot had the in-army flag at the last complete read between
battles; older runs and units with no game ID are true) and `on_roster` (`in_army` or `death` is set): the Roster shows
only units with `on_roster`. A unit that left the army alive is never deleted from the list: it keeps its eBST setup,
death info and battles, and is on the Roster again when the game has it back. Consumers about history (battle statistics,
History, who has ever joined a run, route and house detection, best unit) use every unit; the Roster page, Team Export,
the Roster links and the runs' `unit_count` use `on_roster`. The tracker sets `in_army` as
`backend/app/domain/membership.py` describes.

## Battle

Battle `enemy_stats` entries include `person_id`, the person-data row for named and generic units, or null when unavailable. Older saved battles without the field load with null.

Battle `units` and `enemy_stats` entries include `allegiance`, the faction ID on the unit's battle record (`data/factions.json`), read on every poll so a reveal that changes it shows during the battle; null when not read. Older saved battles without the field load with null.

Battle `units` entries include `guest` (default false): the unit was on your side (team 0) in that battle without being in your army's roster. It is logged as one of your units (`a:<key>` ids in the log, events and map) but is never a run unit, a roster entry or a death; its battle statistics count only when its `key` is one of the run's units (it joined your army). Older saved battles that kept such units in `enemy_stats` (side `player`, `e:<slot>`) are upgraded when loaded: they become guest `units` and every `e:<slot>` reference is rewritten to `a:<key>`.

## Duplicate battles

A battle's identity in a run is `(scenario, quest)`, the quest only when it is in `data/quest_battles.json`. Scenarios 61-85 that are not a battle quest are repeatable and never grouped; scenarios 95, 96, 98, 99 and unset ones are ignored; every other battle is one-time, and two or more copies form a duplicate group (`domain/duplicates.py`). The setting `duplicate_battles` (`"keep_best"` default, `"keep_latest"` or `"ask"`, in `GET/PUT /api/settings`) decides what happens when a battle is filed: with `keep_best` the weaker copies move to `data/battles/<run id>.discarded.json` (ranked by won, enemies defeated, turn, log length, id; `won` is `enemies_start > 0 and enemies_now == 0`), with `keep_latest` every copy but the newest (by id, its start) moves there, with `ask` nothing happens. Groups that exist are listed in both modes.

| Route / event | Contract |
| --- | --- |
| `GET /api/runs/{run_id}/battles/duplicates` | 200 `{groups: [{scenario, quest, name, best, battles: [{id, started_at, ended_at, seconds, turn, enemies_defeated, enemies_start, log_len}]}]}`; copies newest first, groups by scenario; 404 for an unknown run |
| `POST /api/runs/{run_id}/battles/duplicates/resolve` `{keep, discard: [id]}` | moves `discard` to the discarded file and returns `{groups}`; 404 unknown run; 400 if `keep` is in `discard` or an id is not in the run's history; 422 for a bad body |
| `POST /api/runs/{run_id}/battles/restore` `{ids: [id]}` | moves those battles from the discarded file back into the history (ordered by id) and returns `{groups}`; unknown ids are ignored; 404 unknown run |
| `POST /api/runs/{run_id}/battles/discard` `{ids: [id]}` | moves those battles from the history to the discarded file (Undo after a battles import) and returns `{removed}`, how many moved; ids not in the history are ignored; 404 unknown run; 422 for a bad body |
| SSE `battle` `{active, history: true}` | published on every change to the history by these routes and by `keep_best` / `keep_latest` |
| SSE `duplicate_battles` `{run_id, name, kept, kept_turn, discarded: [id]}` | published only when `keep_best` or `keep_latest` set copies aside |

## Update check

`GET /api/update` is always 200 with `{current, latest, url, available, checked}`: `current` is the running version, `latest` the newest published GitHub release as "x.y.z" (null until a check succeeds), `url` its release page (only `https://github.com/adombs/Divine-Pulse/releases/...`, else the latest-release page), `available` true only when `latest` is a higher x.y.z than `current`, `checked` true once a check succeeded. Offline, timeout, HTTP error, rate limit or bad JSON leave `checked` false (logged once at info level, no retry).

The check (`infrastructure/update_check.py`, rules in `domain/updates.py`) starts in the app lifespan (only when background work is on, so tests never use the network) in a worker thread, and runs at most once per session: at start when the setting `check_updates` (bool, default true) is on, or the first time it is turned on. It sends `GET https://api.github.com/repos/adombs/Divine-Pulse/releases/latest` (5 s timeout, `User-Agent: Divine-Pulse/<version>`).

| Route / event | Contract |
| --- | --- |
| SSE `update` `{current, latest, url, available, checked}` | published when a check succeeds, same payload as `GET /api/update` |
| `PUT /api/settings` `{check_updates, update_dismissed}` | `check_updates` bool; `update_dismissed` a version like "1.4.4" (the dashboard hides the banner while it equals `latest`); `""` clears it (stored as null); `GET /api/settings` returns null when unset |

## Problem report

`GET /api/report` is always 200 with `{text}`: a plain-text report for the player to paste into an issue (Settings >
About > Copy problem report). It lists the version, platform, Game setting, the tracker's state and message, the game
files' state and whether a run is active, then up to 50 of tracker.log's newest WARNING, ERROR and CRITICAL lines with
their tracebacks. The player's home folder is written as `~` and their user name, wherever it is a folder in a path, as
`<user>` (`application/problem_report.py`). Read-only; the app sends it nowhere.

## Game assets (imported from the user's dump)

Assets extracted by `app.gamefiles` live in `GAME_ASSETS_DIR` (`infrastructure/paths.py`: `DIVINE_PULSE_GAME_ASSETS`,
else `<data folder>/game-assets` installed, `<repo>/game-assets` from source). `infrastructure/game_assets.py` is the
only reader; callers treat missing assets as not imported yet.

| Route | Result |
|---|---|
| `GET /api/game-assets/status` | `{available, folder, version, dlc, created, files, families, skipped, outdated, languages, contents, job}`. `contents` lists each part of the import (`{id, name, present, detail}`: characters, items, portraits, icons, map, gifts, music, thunder, languages), read from the manifest and `data/music.json`. With no import, the response includes `available`, `folder`, and `job`. The job includes `state`, `phase`, `done`, `total`, and `error`. |
| `POST /api/game-assets/scan` `{dump}` | What the folder holds: `{romfs, exefs, build, version, supported, dlc: {name: path \| null}, parts, importable, problems}`; a missing base has `romfs: null` and a problem entry |
| `POST /api/game-assets/import` `{dump}` | 202 `{job}`; extracts into a temporary folder beside `GAME_ASSETS_DIR`, verifies it, then swaps it in, so a failed import keeps the old assets; 409 while a job runs; 400 for an unsupported build |
| `POST /api/game-assets/import-nsps` `{nsps, keys, keep_dumps?}` | 202 `{job}`. Extracts the selected NSPs using the player's keys and imports the verified outputs. An optional new `keep_dumps` directory retains the raw extraction on success. |
| `GET /api/game-assets/suggestions` | `{keys: {path, source} \| null, nsps: [{path, part, source}]}`: the first prod.keys and the Three Houses NSPs found in Eden's and Ryujinx's folders, base game first, then the update, then DLC. Paths only; the keys are never read. |
| `POST /api/game-assets/verify` | `{ok, checked, errors, warnings}` (lists capped at 200) |
| `POST /api/game-assets/pick-folder` | `{path}` from the desktop folder dialog, `{path: null}` if cancelled; 501 outside the desktop window |
| `POST /api/game-assets/pick-nsps`, `POST /api/game-assets/pick-keys` | Native file dialogs returning `{paths}` for the selected packages and `{path}` for the keys file. |
| `DELETE /api/game-assets` | Removes the imported folder; 409 while a job runs |
| `GET /game-assets/{path}` | A file listed in the manifest (404 otherwise), with an `ETag` from its manifest hash |

`parts` contains one entry each for `base`, `update`, `exefs`, and each DLC title ID. Each entry is
`{id, name, found, path, detail, required}`: `path` and `detail` are strings or null, while `found` and
`required` are booleans. `detail` describes the detected update or build when known. `importable` is a boolean;
`problems` is a list of explanations when an identified part prevents import.

The event stream sends `game_assets` events with the status (including `job`) whenever a job progresses or the
assets change. The frontend reads files through `frontend/src/gameAssets.ts`.
