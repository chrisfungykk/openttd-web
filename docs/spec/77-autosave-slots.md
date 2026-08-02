# 77 — Autosave and save slots (H3)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/openttd.cpp:1288-1317` — the autosave interval timer and `ChangeAutosaveFrequency`.
- `src/fios.cpp:697-751` — `FiosNumberedSaveName`: the numbered-slot ring.
- `src/table/settings/gui_settings.ini:57-63` — `gui.autosave_interval` (uint32, def 10, 0-1440).
- `src/table/settings/gui_settings.ini:649-655` — `gui.max_num_autosaves` (uint8, def 16, 0-255).
- `src/settings_gui.cpp:78-85` — `_autosave_dropdown_to_minutes`: the offered intervals.
- `src/settings_gui.cpp:1420-1424` — picking one writes the setting and resets the timer.
- `src/main_gui.cpp:293-299` / `src/console_cmds.cpp:1848` — `autosave_on_exit`.

Behaviour is ported; **storage is ours**. Upstream writes `.sav` files into
`save/autosave/`; a browser has no such directory, so slots live in IndexedDB
(§4). Downloading a save stays exactly as it was — the export path is unchanged.

## 1. The interval

The autosave timer is a **real-time** timer (`TimerGameRealtime`), not a game
timer: it fires every N wall-clock minutes regardless of game speed or pause.
That matters — an autosave at 4× fast-forward is not four times as frequent, and
a paused game still autosaves. `openttd.cpp:1289` constructs it with a zero
interval so nothing fires until settings load.

The offered intervals (`settings_gui.cpp:79-85`) are:

| index | minutes | meaning |
|---|---|---|
| 0 | 0 | off |
| 1 | 10 | every 10 minutes (**default**) |
| 2 | 30 | every 30 minutes |
| 3 | 60 | every hour |
| 4 | 120 | every two hours |

The stored setting is the *minute count*, not the index (`gui_settings.ini:58-63`
— `SLE_UINT32`, def 10, min 0, max 1440), so a value outside the list is legal
and the dropdown resolves it to the first entry that is `>=` it
(`settings_gui.cpp:500-503`). **0 means off**, and is the only value that does.

`ChangeAutosaveFrequency(reset)` (`openttd.cpp:1314-1317`) takes a `reset` flag.
Without it the elapsed time carries over, so *shortening* the interval below the
elapsed time triggers an autosave immediately — the comment at `:1305-1313` says
so explicitly. We reproduce this: `setIntervalMinutes(n, reset=false)` keeps the
elapsed clock.

## 2. The numbered ring

`FiosNumberedSaveName::Filename()` (`fios.cpp:738-742`):

```cpp
if (++this->number >= _settings_client.gui.max_num_autosaves) this->number = 0;
return fmt::format("{}{}.sav", this->prefix, this->number);
```

So autosaves are `autosave0.sav` … `autosave{max-1}.sav`, written round-robin,
each overwriting the oldest. The counter is **pre-incremented**, so the first
autosave of a session goes to slot 1 when the constructor found slot 0 — and to
slot 0 only when it found none (`number` starts at `-1`, `fios.cpp:701`).

`max_num_autosaves` defaults to **16** and may be 0-255
(`gui_settings.ini:650-655`). Zero is degenerate upstream (the modulo would
divide by nothing) — `++number >= 0` is always true, so every save lands in slot
0. We reproduce that rather than special-casing it: with the ring size at 0 there
is one rewritten slot, which is what the arithmetic says.

## 3. What we add, and why

Two additions have no upstream counterpart because they answer browser-specific
failure modes:

- **A crash-recovery slot.** A browser tab can be closed, crashed or navigated
  away from without any exit hook running. Upstream's `autosave_on_exit`
  (`main_gui.cpp:296`) covers the deliberate exit; the *undeliberate* one needs a
  save written on `visibilitychange`/`pagehide`, which is the only event a
  browser reliably delivers before a tab goes away. It writes to its own reserved
  slot so it cannot evict a periodic autosave.
- **Slots are named, not just numbered.** The manager window shows the game date
  and the wall-clock time each slot was written, because "autosave3" tells a
  player nothing about which one to load.

## 4. Storage

One IndexedDB database, `openttd-web-saves`, one object store `slots`, keyed by
slot id (`autosave:0` … `autosave:15`, `crash`, `manual:<n>`). Each record:

| field | meaning |
|---|---|
| `id` | slot key |
| `kind` | `autosave` \| `crash` \| `manual` |
| `bytes` | the gzipped save, exactly what `saveGame()` returns |
| `savedAt` | wall-clock ms (`Date.now()`) |
| `gameYear` / `gameMonth` / `tick` | so a slot can be described without decoding it |
| `version` | `SAVE_VERSION` at write time |

IndexedDB rather than localStorage: a 256² save is well past localStorage's ~5 MB
string budget, and IndexedDB stores the `Uint8Array` without a base64 round-trip.

Quota exhaustion is not an error the player should see as a crash — a failed
write is reported and the previous slot contents are left intact.

## 5. Determinism

None of this touches the sim. Autosave reads `saveGame()`, which is already
byte-deterministic (spec 34), and the timer runs off `performance.now()` in the
app layer. `src/sim` gains nothing and the hash is untouched.
