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

## Order

Option 1, then 2. Option 3 if players ask. Options 4 and 5 not unless something changes.
