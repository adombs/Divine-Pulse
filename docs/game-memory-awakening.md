# Fire Emblem Awakening in memory

Where Divine Pulse finds Fire Emblem Awakening's data in Citra and its forks, and how each fact was confirmed. The
Three Houses counterpart is [game-memory.md](game-memory.md). The code is `backend/app/gamemem/citra.py` (where the
3DS's memory is) and `backend/app/gamemem/awakening.py` (what the game keeps in it).

Everything here was read on 2026-12-28 from the USA game (title `00040000000A0500`) in Lime3DS 2118.2 on Windows, on
the Premonition and Prologue maps, and compared with the game's own screens. Nothing writes to the game's memory: the
values marked "set and read back" were set in a separate test copy of the emulator to see what the game shows for them.

## The 3DS's memory in the emulator

- The main memory (FCRAM) is one ordinary allocation of 256 MiB, in a region of `0x10001000` bytes, starting `0x40`
  bytes into it.
- The game's addresses for its heap are `0x14000000` plus the place in FCRAM.
- Seen on Windows only. macOS and Linux use the same emulator code but haven't been checked.
- Lime3DS also answers memory reads on a local UDP port (Citra's scripting server, 45987). It returned the same bytes,
  32 at a time. Divine Pulse doesn't need it.

## Armies and units

The army table is 8 entries of 12 bytes: first unit, last unit (addresses, both 0 when empty), and the entry's own
index (u16). Entry 0 is the player's army, 1 the enemy's, 7 the unused records. The others were empty, so what they are
isn't known. The table is found by its shape (the indexes 1 to 7, 12 bytes apart), then checked: every unit in an entry
points back at it. The search found exactly one table on both maps.

A unit is `0x110` bytes:

| At | Type | What | Confirmed by |
|---|---|---|---|
| `+0x08`, `+0x0C` | address | Previous and next unit in the army | Walked both armies |
| `+0x64` | address | Character record | Names on screen |
| `+0x68` | address | Class record | Class on screen |
| `+0x6C` | address | Its entry in the army table | Both armies |
| `+0x74` | address | Avatar data; 0 for everyone else | Name on screen |
| `+0x84` | 8 × s8 | Stats gained from level-ups: HP Str Mag Skl Spd Lck Def Res | Frederick's level 2: HP, Str and Skl +1 |
| `+0x8D`, `+0x8E`, `+0x8F` | u8 | Level, EXP, HP now | On screen; EXP set and read back |
| `+0x90`, `+0x91` | u8 | Tile, x and y | Before and after a move |
| `+0xA0` | 5 × 4 bytes | Items: ID (u16), uses left, flags (`0x10` equipped) | On screen, and after an attack |
| `+0xB4` | 5 × u16 | Equipped skills | Number shown on screen |
| `+0xBE` | 6 × u8 | Weapon EXP: sword, lance, axe, bow, tome, staff | Ranks on screen |

Weapon ranks: E below 15, D from 15, C from 35, B from 60, A from 90. Both sides of each boundary were set and read back.

Avatar data: the name (UTF-16) at `+0x00`, the asset at `+0x1A` and the flaw at `+0x1B`, each 1 to 8 in the stats' order.
An asset adds HP 5, Str 2, Mag 2, Skl 2, Spd 2, Lck 4, Def 2 or Res 2; a flaw takes HP 3, Str 1, Mag 1, Skl 1, Spd 1, Lck 2,
Def 1 or Res 1. All sixteen were set and read back.

**A stat on screen = the character's base + the class's base + gains (+ the avatar's asset and flaw).** Right for every stat
of the four Prologue units.

## Characters and classes

- **Character**: addresses of its text IDs at `+0x08` (`PID_…`), `+0x0C` (`FID_…`), `+0x10` (`JID_…`) and `+0x14`
  (`MPID_…`, its name; 0 for the avatar), and 8 signed base stats at `+0x1C`. The cast is one array, `0x238` bytes each.
- **Class**: `JID_…` at `+0x08`, `MJID_…` (its name) at `+0x10`, 8 base stats at `+0x18`, 8 stat caps at `+0x30`,
  movement at `+0x51`, and at `+0x54` whether it uses each of the six weapon types.
- A chapter can bring its own characters, with the chapter in their ID (`PID_P001_…`). The Premonition's level 20 Chrom and
  avatar are such copies, not the player's units.

Text IDs are Shift-JIS and aren't aligned.

## Names, items and skills

- **Names** come from the text the game has loaded, in the language it runs in. The archive is found by its name,
  `MESS_ARCHIVE_GameData`, `0x20` bytes after its header (file size, data size, number of pointers, number of labels). After
  the data, each label is the place of a text (UTF-16) and of its ID. It holds characters (`MPID`), classes (`MJID`), items
  (`MIID`), skills (`MRSID`) and chapters (`MCID`).
- **Items** are an array by item ID, `0x38` bytes each: `IID_…` at `+0x00`, `MIID_…` at `+0x04`, the ID at `+0x0C`, its type at
  `+0x10`, full uses at `+0x17`. An unbreakable item has 0 uses. The types are 0 sword, 1 lance, 2 axe, 3 bow, 4 tome, 5 staff,
  6 Dragonstone, 7 Beaststone, 8 and 9 what only monsters use, 10 everything else. Read from both memory dumps on
  2027-01-01: the types fit the names of all 197 items.
- **Skills** are an array by skill ID, `0x1C` bytes each: `SID_…` at `+0x00`, the ID at `+0x04`, `MRSID_…` at `+0x08`.

Neither array has a fixed address: each is found through one ID it is known to hold.

## Not known yet

Pair-up, supports, children, skills learned but not equipped, the convoy, the chapter and turn, how a fallen unit is marked,
what tells one save from another, forged weapons, the other regions and updates of the game.
