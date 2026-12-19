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

Traffic on the local network is plain HTTP. The token keeps other devices out but not someone listening on the same
network; HTTPS on a LAN needs a certificate the phone trusts, which is hard to make simple. State that plainly in the
setting's text, keep the companion read-only, and leave HTTPS as a later step if players ask.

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
