# Mobile

Divine Pulse on a phone or tablet. The short answer: a phone can't read a game's memory, so the first mobile version
is a second screen for the desktop app, not a separate app.

## What exists

- The app is a FastAPI backend serving a React (Vite) frontend, shown in a pywebview window (`backend/app/desktop.py`).
- The server listens on `127.0.0.1` only (`HOST` in `backend/app/__main__.py`), on the port in Settings.
- The frontend already has about 80 `@media` rules, so many pages adapt to narrow widths, but nothing has been
  designed or tested for a phone.

## Options

| Option | What a player gets | Size | Risk |
|---|---|---|---|
| **1. Phone companion on the local network** | Open Divine Pulse on a phone while playing on the PC: the roster, the battle view, unit details, beside the game instead of over it | Medium | The server is reachable by other devices: needs pairing and a token |
| 2. Installable web app | The companion added to the home screen, with an icon, full screen, reconnecting when the PC wakes | Small, after 1 | Little |
| 3. Read-only run viewer | Look at a finished run away from the PC, from an exported file | Medium | Little |
| 4. Native app | App store presence | Large | Store rules, two more platforms to build and test; little gain over 1 and 2 |
| 5. Emulators on the phone | Track a game played on the phone itself (Android builds of Azahar, Eden and others exist) | Large | Reading another app's memory on Android needs root, and iOS doesn't allow it: not feasible for most players |

## Where it stands (December 2026)

Stages 1 to 3 of option 1 are pull request #555 (issue #550), waiting on review and a test with the game. What it settled, beyond
the plan below:

- **The socket decides, not Host.** A request is a phone's when it arrived on the network socket (ASGI `server` equals
  the companion's address), so a phone sending `Host: localhost` gets no loopback rules. `security.py`'s
  `lan_rejection` holds the rules; the Origin and Sec-Fetch-Site checks are shared with the loopback ones.
- **Two reads joined the phone's list**, trimmed: the app can't start without `/api/settings` and
  `/api/game-assets/status`, so a phone gets both without the save folder, window, port and game-file folder.
- **Game pictures load without a token**, because `<img>` can't send a header. They hold no run data. If that should
  change, the phone would fetch them as blobs: a larger change to `gameAssets.ts` and every image.
- **On and off apply after a restart**: one `uvicorn.Server` is started with both sockets (`Server.run(sockets=…)`),
  and it can't add one later. A failed bind leaves loopback as it was and says why on the Settings row.
- **The event stream** on a phone is read with `fetch` (`fetchEventSource.ts`), reconnecting after 3 s; a 401 sends
  the phone back to the pairing page. A phone doesn't take the PC window's start-up notices.

- **A phone follows the PC's run.** Opening a run in the app means telling the PC to load it, which a phone may not do.
  Until 25 December that left a paired phone on Home for good. Now the PC's active run counts as open on a phone, and
  the phone changes with it. No check of single routes showed this; only pairing a browser and opening the run did, so
  each new page should be tried that way: serve the app on `127.0.0.1` and `127.0.0.2`, with the second as the
  companion's address, and nothing reaches the network.

Stage 4, the pages, is pull request #617, and option 2 is #616 (issue #559). Both contain #555. At 390 px:

| Page | Now | Still to do |
|---|---|---|
| Navigation | Every page's icon in reach (#617) | Nothing |
| Home | The PC's run; nothing to load or start | Nothing |
| Settings | Spoilers, Battle Replay and Appearance, which the browser keeps itself (#617) | Nothing |
| History, Archive | Fine | Nothing |
| Roster | The table scrolls sideways under a fixed name column | The header's buttons take three rows: fold them into More. After #597 and #613, which change the same file |
| Battle | Export Video, Delete, notes and bookmark stars are left out (#617) | The legend covers part of the map and the camera and zoom row runs off the edge: start the legend closed, and put camera and zoom in one menu. After #540, which changes the same file |
| Planner, ruleset, a unit's eBST | Readable; a change is refused with the PC's message | Hide the editing. After #612 and #613 for the Planner |

What installing from the home screen can't settle here, and needs a real phone:

- **Android** installs a web app fully only from a secure address, and the companion is plain HTTP. The icon may open an
  ordinary browser tab there. HTTPS on a home network needs a certificate the phone trusts, so this stays a limit to
  state, not to work around.
- **iPhone** may keep the home-screen app's storage apart from Safari's, so it may need pairing once more.
- **Sleep**: a connection cut by sleep can stay dead without an error. #616 counts 40 seconds without the PC's
  15-second keep-alive as a drop, and reconnects at once when the page is shown again.

## Option 1 in detail

1. **Off by default.** A Settings switch, "Use on other devices", listens on the local network as well.
2. **Pairing.** The PC shows a QR code holding its address and a one-time code. The phone scans it, gets a token, and
   every request carries it. Revoke devices in Settings.
3. **Read-mostly.** The companion shows pages; settings, deleting and importing stay on the PC.
4. **Phone layouts** for Roster, Battle and Unit pages first, following [UI design](../ui-design.md), checked at phone
   width in the running app.
5. **Live updates** as the desktop gets them, over the same channel.

Security: binding beyond `127.0.0.1` exposes the API. Pairing tokens, refusing every unpaired request, and the
firewall prompt on Windows all need to be designed together; this is the part to get reviewed.

## What option 1 changes in the code

| Part | Today | For the companion |
|---|---|---|
| Listening address | `HOST = "127.0.0.1"` (`backend/app/__main__.py`) | Also the PC's LAN address while the setting is on; loopback stays as it is |
| Request checks | `interface/security.py` allows only loopback names in `Host` (`ALLOWED_HOSTS`), checks `Origin` and `Sec-Fetch-Site`, and sends a strict Content-Security-Policy | A paired device's token, checked before those rules for any non-loopback request; the CSP and same-origin checks stay |
| What a phone may call | `interface/api.py` has 22 `GET` routes and 38 that change something | Paired devices get the `GET` routes and nothing else at first: reading is the companion's job |
| Live updates | `/api/events`, a server-sent event stream (`frontend/src/eventStream.ts` lists its events: units, runs, battle, auto) | Works over the network as it is; the phone reconnects the same way the desktop window does |
| Pages | About 80 `@media` rules; nothing designed for a phone | Roster list and unit card, the live Battle page's unit list, then History's battle list |

### Which reads a phone gets: an allowlist, not "every GET"

"The `GET` routes and nothing else" is too wide: some reads describe the PC rather than the run. On `release/1.6.0`,
`interface/api.py`'s reads fall into three groups:

| Group | Routes | For a paired phone |
|---|---|---|
| The run and the game as played | `/runs`, `/runs/{id}/units`, `/plans`, `/ebst`, `/ruleset`, `/battle`, `/runs/{id}/battles`, `/battles/records`, `/auto`, `/events`, `/health` | Yes: this is the companion |
| The PC itself | `/settings` (holds `save_folder`, a local path: `domain/settings.py`), `/about` (the data folder's path), `/save-backups`, `/storage`, `/game-assets/status`, `/memory/check`, `/update`, `/runs/deleted` | No. They describe folders, disks and the install, and none helps beside the game |
| Whole-run downloads | `/runs/{id}/export`, `/runs/{id}/battles/export`, `/runs/{id}/battles/duplicates` | Not at first: large, and option 3 is where they belong |

So the token check needs a list of what a paired device may read, kept next to the routes, and a test that fails when
a new `GET` route is added without being put in a group (as `tests/test_frontend_parity.py`, in pull request #412, does for the frontend's
copies of backend rules). A route left out is refused, which is the safe default.

### How the token fits the checks that exist

`interface/security.py`'s `rejection()` refuses any `Host` outside `ALLOWED_HOSTS` (loopback names), which is what
stops DNS rebinding. With the setting on, the PC's own LAN address joins that set, and only for requests carrying a
valid token; the token travels in a header the frontend adds (kept in the phone's browser storage), never in a
cookie, so another site open on the phone can't make the browser send it. The `Origin` and `Sec-Fetch-Site` checks
stay as they are: the phone loads the companion from the PC's own address, so its requests are same-origin.

Traffic on the local network is plain HTTP. The token keeps other devices out but not someone listening on the same
network; HTTPS on a LAN needs a certificate the phone trusts, which is hard to make simple. State that plainly in the
setting's text, keep the companion read-only, and leave HTTPS as a later step if players ask.

### The live stream can't carry a header

The token is planned as a header the frontend adds, but live updates come over `/api/events` through the browser's
`EventSource` (`frontend/src/eventStream.ts`), and `EventSource` can't set request headers. Three ways round it:

| Way | Cost | Catch |
|---|---|---|
| Read the stream with `fetch` and a body reader instead of `EventSource` | `eventStream.ts` already hides the source behind `EventSourceLike`, so a fetch-based reader can stand in for the phone only | Reconnecting, which `EventSource` does by itself, becomes ours to write and test |
| A one-use stream ticket in the query string, got with the token from a normal request | Small | The ticket appears in URLs and could reach logs: it must expire within seconds and work once |
| A cookie set at pairing | Smallest | Rejected above: another site open on the phone could make the browser send it |

The first is the one to build: it keeps the token out of URLs and needs no new route. The desktop window keeps
`EventSource`, since loopback requests need no token.

### Listening on a second address

`__main__.py` starts one `uvicorn.Server` bound to `HOST` on the Settings port, and `_port_free` and `_any_free_port`
test that port on loopback only. For the companion:

- Bind a second socket on the LAN address (not `0.0.0.0`, which would also take VPN and virtual adapters) and pass
  both to the one server (`Server.run(sockets=[...])`), so loopback keeps working exactly as now if the LAN bind fails.
- The port check has to test the LAN address too, or a port free on loopback but taken on the LAN makes the second
  bind fail quietly. A failed LAN bind turns the setting off and says why on the Settings row.
- Turning the setting on or off rebinds without a restart only if the server can add and drop a socket; if uvicorn
  can't, the setting says "applies after restart", the way a port change does today.
- On Windows the first LAN bind brings up the firewall prompt. The Settings text says to expect it and to allow
  private networks only.

### Pairing without a QR code

No QR library is in `backend/requirements.txt` or the frontend's dependencies, and a new dependency is proposed on its
own (the [rules](../agent-loop.md#approval)). Pairing can start without one: the Settings row shows the address to
type (`http://192.168.x.y:port`) and a six-digit code that lasts two minutes. The phone opens the address, enters the
code, and gets the token. A QR code can come later as its own proposal, with the library's size and licence stated.
The code is checked with a constant-time compare and locks after five wrong tries, since six digits can be guessed
over a few thousand requests otherwise.

### Phone layouts: where the pages stand

The smallest widths the CSS designs for today are 560 and 640 px (five rules each); only three rules go below 500 px,
and phones are 360 to 430 px wide. The sidebar already collapses (`.app.nav-collapsed` in
`components/sidebar-motion.css`), but to an icon rail, which still takes width a phone doesn't have. The first layout
work, before any page:

1. A bottom bar or a menu button in place of the rail below about 600 px, for the three companion pages only.
2. The Roster as a list of unit cards instead of its table (the wide-table work in issue #446 helps the PC, not this).
3. The Battle page's unit list stacked under the map, or the map left out on a phone at first.

Each is checked at 375 px in the running app, as [UI design](../ui-design.md) asks, beside the desktop layout so
neither gets worse.

### Stages and their tests

| Stage | What lands | Tests | Needs the game |
|---|---|---|---|
| 1 | The route groups and the test that every `GET` route is in one | Backend unit test over `interface/api.py`'s routes | No |
| 2 | The setting, the second socket, the token check in `security.py`, pairing by code | `rejection()` with LAN hosts, with and without a token; code expiry and lockout; a failed LAN bind | No |
| 3 | The fetch-based event reader for paired devices | Reconnect and token refusal with a fake stream, beside `eventStream.ts`'s in `scripts/test-resilience.mjs` | No |
| 4 | Phone layouts for Roster, Battle, Unit | Frontend scripts at phone width; a check in the running app | Useful, for the live Battle page |
| 5 | Manifest and icons (option 2) | The manifest is served and the CSP still allows it | No |

Stages 1 to 3 are security work and go into one pull request for review together; nothing listens on the LAN until
all three are in.

## Packaging (option 2)

An installable web app needs a manifest file and icons, both static files the frontend can ship, and no service
worker: a companion that only shows live data from the PC has nothing to do offline. No new dependency is needed.
A native wrapper (option 4) would add store accounts, signing and review for two platforms for the same pages.

## Emulators on the phone, looked at again

Reading another app's memory on Android needs root, and iOS forbids it, so the phone can't read its own emulator. One
route is worth checking before ruling option 5 out for good: **if an Android emulator serves memory over the network
itself** (Citra's scripting RPC, if Azahar's Android build kept it), the desktop app could read the phone's game the
way it would read a local Citra with the RPC ([3DS plan](3ds.md#reading-the-citra-family)). That would make the phone
the console and the PC the companion. Verify first: whether any Android build of Azahar, Lime3DS or Eden keeps a
network memory interface, and whether it is on by default (it should not be, and turning it on is the player's step).

## Order

Option 1, then 2. Option 3 if players ask. Options 4 and 5 not unless something changes.
