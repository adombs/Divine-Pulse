# Games and emulators by console

Every Fire Emblem game a player might want Divine Pulse for, the emulators it runs on, and how it could be read. Facts
about games and emulators here are general knowledge, unchecked against a copy or a running program: each section
ends with what to verify first. Only Three Houses on Eden has been tested.

## At a glance

| Console | Games | Emulators | How memory could be read | Fit |
|---|---|---|---|---|
| Switch | Three Houses (supported), Engage, Three Hopes, Warriors | Eden, Ryujinx forks, FE3H Recomp (supported); other yuzu forks | The existing Switch layouts (`gamemem/emulators.py`, `ryujinx.py`) | Engage reuses the most |
| 3DS | Awakening (detected in 2.0.0), Fates (three versions), Echoes | Citra and forks: Azahar, Lime3DS, Mandarine, Borked3DS | FCRAM in the emulator's process; Citra's scripting RPC | #352 stage 3 is already planned |
| GBA | FE6 (Binding Blade, Japan only), FE7 (Blazing Blade), FE8 (Sacred Stones) | mGBA, RetroArch (mGBA and VBA-M cores), NanoBoyAdvance | Fixed map: EWRAM `0x02000000`; mGBA scripting or GDB stub; RetroArch network commands | Easiest to read; decompilation projects document the structures |
| DS | FE11 (Shadow Dragon), FE12 (New Mystery, Japan only) | melonDS, DeSmuME | Fixed map: main RAM `0x02000000` (4 MiB); DeSmuME has Lua scripting | Small, well-understood memory |
| GameCube, Wii | Path of Radiance, Radiant Dawn | Dolphin | Dolphin's emulated RAM, found the way Dolphin Memory Engine does | Popular; large community |
| SNES and earlier | FE1 to FE5 (Japan only) | Many | Fixed maps | Smallest audience |
| Switch 2 | Fortune's Weave (announced) | None usable | None: see below | Wait |

## Switch

**Engage** and **Three Hopes** run on the same emulators as Three Houses, so the cross-platform memory work carries
over (see [other games](../other-games.md#what-is-specific-to-three-houses) for the code split). Engage is a
roster-and-class game: emblem rings, bond rings and inheritance are new. Three Hopes and Warriors are action games,
so only roster, classes and progress apply: no battle log, map or turn history.

**Real hardware** has no memory access without custom firmware. Homebrew sysmodules that serve memory over the network
exist on modded consoles; Divine Pulse should not depend on modding a console, so treat this as out of scope unless the
maintainer decides otherwise.

**Verify first:** Engage's main program can be told apart from Three Houses' by the existing search; the roster table's
location; which yuzu forks besides Eden keep the fastmem layout.

## 3DS

#352 plans Awakening first. **Fates** (Birthright, Conquest, Revelation) and **Echoes** share the 3DS memory work, so
once Awakening's FCRAM locator exists each is a new game reader on the same console. Fates adds My Castle and the
child units; Echoes has a different stat and class system (no weapon ranks, skills come from weapons).

Citra and its forks keep the same internals, so one locator should serve the family. Citra's scripting RPC (a UDP
server that reads and writes memory) may avoid scanning the process; check whether each fork kept it and whether it is
on by default.

**Seen in the running game (#618):** FCRAM in Lime3DS on Windows, its RPC, and Awakening's units. **Verify first:** FCRAM on
macOS and Linux and in the other forks.

## GBA

Three games, the most documented memory in the series: decompilation projects for FE8 and others describe unit
structures, the unit table and the chapter state. Memory is a fixed map, so a reader only needs to find EWRAM in the
host process (or ask the emulator).

- **mGBA** has a Lua scripting API and a GDB stub; either could serve memory without scanning.
- **RetroArch** has network commands that read core memory, if enabled in its settings.
- Window titles often show the ROM's file name rather than the game's, so detection should also read the cartridge
  header (game code at `0x080000AC`) from memory.

**Verify first:** the unit table address in each region's build (US, EU, JP and fan translations differ); mGBA's
scripting on Windows, macOS and Linux; licences of any documentation used.

## DS

**Shadow Dragon** (FE11) had an English release; **New Mystery** (FE12) is played in English through a fan
translation, which may move addresses. melonDS and DeSmuME keep main RAM as one 4 MiB block, which a scan for a known
header can find. DeSmuME's Lua scripting is another way in.

**Verify first:** the unit table in FE11 US and EU; whether the FE12 translation changes it.

## GameCube and Wii

Path of Radiance and Radiant Dawn on **Dolphin**. Dolphin's emulated RAM is found the same way across its versions by
tools like Dolphin Memory Engine, so this is a well-trodden path. Large games with supports, bonus experience and
transfers between the two.

**Verify first:** the Dolphin memory locator on all three OSes; whether a community memory map exists for each game.

## Switch 2

**Fire Emblem: Fortune's Weave** is announced for Switch 2. No usable Switch 2 emulator exists, and real hardware has no
memory access, so memory reading isn't possible. The one route that doesn't need memory is reading the screen: a
capture card and text recognition of the unit screens, as the maintainer's earlier OCR stat tracker did. That is a
different product (slower, less complete, sensitive to language and resolution) and would be its own large proposal.

**Verify first:** nothing until the game is out; then whether its unit screens are readable at capture resolution.

## Telling which game and version is running

Every reader has to answer two questions before it reads a unit: which game this is, and which build of it, because
addresses move between regions and updates. Today one table answers both for Three Houses.

**How it works today** (`backend/app/gamemem/fe3h.py`, release/1.6.0): `_find_main` walks the emulator's candidate
regions for the main program's `MODULE_HEADER` (a zero word, then `MOD0`), then compares 16 bytes at each
`GameVersion.build_id_offset` with that version's GNU build ID. `VERSIONS` holds one entry (1.2.0, build
`89048449…02D3`, roster at `0x1B127E4`). The build ID is checked again on every read (`_read_once`), so a game that
is closed or swapped mid-session stops the reading instead of decoding another program's memory. When nothing matches,
the message names the supported versions ("FE3H 1.2.0 isn't running in Eden …"). Game files use a second identifier:
the Switch title ID (`0100` and 12 hex digits) found in file and folder names (`gamefiles/dump.py`,
`infrastructure/game_file_suggestions.py`) and in NSP headers (`infrastructure/nsp_extractor.py`).

**What each console offers.** Each has an identifier the game can't change, readable from the same memory a reader
already needs, so no console has to rely on window titles (which show file names, a fork's own wording, or nothing):

| Console | Identifier in memory | Where | Builds that differ | Files |
|---|---|---|---|---|
| Switch | GNU build ID of the main program | After `MOD0`, at a per-build offset (today's method) | Each update is a new build ID | Title ID in names and NSP headers |
| 3DS | Title ID (program ID) | Kernel or emulator state, not FCRAM: Citra's RPC or the window | Region (each region has its own title ID) and updates | Title ID in CIA and 3DS headers |
| GBA | Game code (4 characters) and version byte | Cartridge header, `0x080000AC` and `0x080000BC` (ROM, mapped in the emulator) | Region by the code's last letter; revisions by the version byte; fan translations keep the code | The same header at the start of the ROM file |
| DS | Game code (4 characters) | The cartridge header the firmware copies to main RAM (`0x027FFE00`, code at `+0x0C`) | Region by the last letter; the FE12 translation keeps the Japanese code | The same header at the start of the ROM file |
| GameCube, Wii | Game ID (6 characters: code and maker) and disc revision | The disc header Dolphin keeps at the start of emulated RAM (`0x80000000`) | Region by the code's fourth letter; disc revision byte | The same header at the start of the disc image |

**What the layer needs.** `VERSIONS` becomes a per-game table of `(console, identifier, revision) → addresses`, one row
per supported build, each game's rows beside its reader ([architecture](many-games-architecture.md)). The console
layer reads the identifier; the game layer only supplies its rows. Three things carry over from today unchanged:
check the identifier again on every read, refuse a build with no row rather than guess its addresses, and name the
supported builds in the message. Fan translations are the one case an identifier can't settle (same code, moved
text and sometimes moved tables): treat each as its own row, recognised by a second check of a few known bytes, and
only once a player asks for it.

**Verify first:** each game's codes and IDs per region from a copy (none are written down here on purpose: guessed IDs
would end up in a table); that Dolphin keeps the disc header at the start of RAM in every version; where each Citra
fork exposes the running title ID.

## What this means for the order

See [build order](build-order.md). In short: finish the 3DS through Awakening (already planned), then the GBA (cheap,
well documented, three games at once), then Engage on Switch, then DS and Dolphin. Switch 2 waits.
