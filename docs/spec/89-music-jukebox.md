# Spec 89 — Jukebox: playlist model, music window, volume (J2)

Roadmap v5, RUN J phase 2. J1 gave sound *effects* a bus; this is music: the
playlist state machine, the window over it, the volume setting, and a playback
seam that is deliberately inert.

Source: `ref/openttd` @ 15.3 (`14ec60f2`) — `src/music_gui.cpp`,
`src/base_media_music.h`, `src/table/settings/multimedia_settings.ini`.

Files: `src/audio/music_playlist.ts`, `src/audio/music_player.ts`,
`src/audio/music_settings.ts`, `src/ui/pix/window_music.ts`,
`src/app/commands_table.ts`, `src/app/main.ts`.
Tests: `test/ui/music_j2.test.ts`.

## 0. The gate this phase sits behind

**Nothing is audible, by design and not by omission.** OpenTTD's music is
MIDI played through a soundfont, and the soundfont is a licensed,
owner-provided asset — Roadmap v5's standing gated bucket, the same gate spec
15 recorded for the `.cat` sound assets J1 needs. There is no MIDI decode
pipeline in this repo and this phase does not add one.

What is shipped is everything on the near side of that gate: the playlist
model, the window, the volume setting, and the `MusicSource` seam. When a
soundfont lands, wiring it is one `setSource(...)` call — no window and no
playlist change. Shipping the state machine now, tested against upstream's,
is worth more than shipping nothing until an asset arrives.

## 1. Catalogue shape (`base_media_music.h:16-23`)

| constant | value | meaning |
|----------|-------|---------|
| `NUM_SONGS_CLASS` | 10 | tracks per style class |
| `NUM_SONG_CLASSES` | 3 | old style / new style / Ezy Street |
| `NUM_SONGS_AVAILABLE` | 31 | `1 + 3*10` — the theme song plus three classes |
| `NUM_SONGS_PLAYLIST` | 32 | custom-playlist cap |

`MusicTrack` is `MusicSongInfo` (`:35-44`) trimmed to `{catalogueIndex,
trackNr, name}` — filename and MIDI-decode metadata belong to whatever
eventually reads the soundfont, not to the UI. `catalogueIndex` 0 is always
the theme song.

## 2. Playlists (`PlaylistChoices`, music_gui.cpp:50-59)

Seven ids: `All`, `OldStyle`, `NewStyle`, `EzyStreet`, `Custom1`, `Custom2`,
`ThemeOnly`. Only the first six are buttons (`WID_M_ALL`..`WID_M_CUSTOM2`,
`:641-646`).

**`ThemeOnly` is never selectable.** Upstream switches to it automatically for
the title-screen menu rather than letting the player pick it (`:153`,
`:287-290`). This port has no main-menu music state yet, so the enum member
exists for structural parity and nothing selects it — recorded here so its
absence from the button row reads as intent rather than an oversight.

### Building (`MusicSystem::BuildPlaylists`, music_gui.cpp:103-141)

Track 0 goes **only** to `ThemeOnly` (`:118-119`). Every other track joins
`All` and its style class, `style = floor((catalogueIndex - 1) / 10)`.

Custom playlist slots are stored **1-based with 0 meaning unused**
(`:130-140`, inverse at `:443-444`), so `customSlots()` returns
`catalogueIndex + 1` and loading subtracts one.

## 3. Shuffle (`music_gui.cpp:207-236`)

`Shuffle` and `Unshuffle` are one function here: both rebuild `active` from
the unshuffled standard list and re-find the current song's new position, so
toggling never loses your place. Only the middle step differs.

The shuffle itself is a **forward** Fisher-Yates, `j = i + rand(len - i)`,
matching `:213-216` exactly.

**The RNG is `InteractiveRandom()` upstream (`:214`, `:347`), not `_random`** —
explicitly the non-deterministic one, because shuffling your jukebox must not
perturb replay. Ours mirrors that: `RandIntFn` is injectable (tests seed it),
defaults to `Math.random`, and lives in `src/audio/` — outside `src/sim/`,
where the lint rules would forbid it. Nothing here is reachable from the sim
and nothing touches the determinism hash.

## 4. Position (`ChangePlaylistPosition`, music_gui.cpp:413-422)

Inlined into `next`/`prev` (`:267-282`), since nothing calls it with an
arbitrary offset. Wraps in both directions; an empty list pins position to 0.

`seekToPosition` has **no upstream equivalent**. Upstream's main window has no
clickable track list — only the separate `MusicTrackSelectionWindow`
(`:478-622`) clicks tracks, and those clicks add/remove rather than seek. This
is the hook our single window uses for "click a track to make it current".

## 5. Custom playlist edits (music_gui.cpp:326-406)

- `PlaylistAdd` (`:326-358`): appends to the selected custom list and into
  `active` — at a random position when shuffled (adjusting `position` if the
  insert landed at or before it), at the end otherwise. Capped at
  `NUM_SONGS_PLAYLIST`.
- `PlaylistRemove` (`:364-392`): simplified. Removes by position in `active`
  from both `active` and the custom list, keeping `position` on the same song.
  Upstream's iterator-distance restart check is dropped because its purpose —
  "reload if you deleted what is currently playing" — is the caller's here;
  the window re-reads `current()` after every model call regardless.
- `PlaylistClear` (`:398-406`): straight port.

## 6. Window (`window_music.ts`)

Ports `MusicWindow` (`music_gui.cpp:673-780`): transport buttons
(prev/play/stop/next), shuffle toggle, volume, the six playlist buttons, and a
track list.

**One window instead of two.** Upstream splits playlist *editing* into
`MusicTrackSelectionWindow` (`:478-622`) with a left/right add-remove pair.
Ours folds "which track is active" browsing into the same list, since nothing
needs the split until custom-playlist editing grows a UI. The model already
carries `addToCustom`/`removeFromActive` for when it does.

Track-line fallback text mirrors `:761-762`, where upstream shows
`STR_MUSIC_TITLE_NOMUSIC` when `BaseMusic::GetUsedSet()->num_available == 0`.
Ours has three fallback states instead of one (§7).

Opened via `win.music` in `commands_table.ts`, default binding `Shift+F12`.

## 7. Playback seam (`music_player.ts`)

`MusicSource.fetchTrack(catalogueIndex) → Uint8Array | null` is the whole
interface; a null means "this source has nothing for that track" (a partial
soundfont), which is different from throwing.

`MusicStatus` distinguishes four states, and the distinction is the point:

| status | means |
|--------|-------|
| `not-installed` | no source wired, or the source has nothing for this track — expected and permanent until a soundfont exists |
| `stopped` | a source is wired and idle |
| `playing` | a source produced data |
| `error` | a wired source **threw** — a real fault |

A player that collapses "no music installed" into "music is broken" makes the
gated-asset state indistinguishable from a bug. `play()` degrades cleanly at
every step and only an actual exception reads as `error`.

## 8. Volume (`music_settings.ts`)

`music.music_vol` — `SLE_UINT8`, default 50, range 0-127
(`multimedia_settings.ini:111-119`). Kept on the **0-127 scale** in storage
rather than normalised to 0..1, so the stored number means what upstream's
does; `musicVolumeGain()` converts at the WebAudio boundary.

Persistence follows J1's effects volume (`audio/settings.ts`), itself
following H3's autosave setting: localStorage with a fallback, because a
browser has no `openttd.cfg`. A garbage or out-of-range stored value falls
back to the default; a storage failure is swallowed rather than interrupting
play.

Playlist and shuffle defaults: `music.playlist` 0-5 default 0,
`music.shuffle` default false (`multimedia_settings.ini:101-155`).

## Deferred, documented

- **Audible playback** — the gated soundfont, above. The seam is complete.
- **Custom-playlist editing UI** — the model supports it; no window does.
- **Main-menu / title-screen music mode**, and with it `ThemeOnly` selection
  and the `GM_MENU` branch of `ChangePlaylist` (`:147-164`).
- **Custom playlist persistence** — `customSlots()` produces the saveable
  1-based form (`SaveCustomPlaylist`, `:428-446`), but nothing stores it yet;
  there is no `openttd.cfg` and the caller decides where settings live.
