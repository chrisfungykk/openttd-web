/**
 * J2: the music playlist model — `MusicSystem` (`ref/openttd/src/music_gui.cpp:40-422`),
 * pure state so it is testable without an `AudioContext` or a soundfont. The
 * window (`../ui/pix/window_music.ts`) is layout + click routing over this;
 * actual playback attempts are `music_player.ts`. Presentation-only: nothing
 * here is reachable from `src/sim` and it never touches the determinism hash.
 *
 * Upstream constants: `base_media_music.h:16-23` — NUM_SONGS_CLASS=10,
 * NUM_SONG_CLASSES=3 (old/new/ezy style), NUM_SONGS_AVAILABLE=1+3*10=31 (the
 * theme song plus three 10-track classes), NUM_SONGS_PLAYLIST=32 (custom
 * playlist cap). Settings defaults: `table/settings/multimedia_settings.ini:
 * 101-155` (`music.playlist` 0-5 default 0, `music.shuffle` default false).
 */

/** `base_media_music.h:16-20`. */
export const NUM_SONGS_CLASS = 10;
export const NUM_SONG_CLASSES = 3;
export const NUM_SONGS_AVAILABLE = 1 + NUM_SONG_CLASSES * NUM_SONGS_CLASS;
/** `base_media_music.h:23` — max length of a custom playlist. */
export const NUM_SONGS_PLAYLIST = 32;

/**
 * A track in the music set catalogue (`MusicSongInfo`, base_media_music.h:
 * 35-44), trimmed to what the UI needs — no filename/MIDI decode metadata,
 * that belongs to whatever eventually reads the soundfont in `music_player.ts`.
 * `catalogueIndex` is the 0-based slot in the 31-entry set; index 0 is always
 * the theme song, which standard playlists other than `ThemeOnly` exclude
 * (music_gui.cpp:118-126).
 */
export interface MusicTrack {
  catalogueIndex: number;
  trackNr: number;
  name: string;
}

/** `PlaylistChoices` (music_gui.cpp:50-59). */
export enum PlaylistId {
  All = 0,
  OldStyle = 1,
  NewStyle = 2,
  EzyStreet = 3,
  Custom1 = 4,
  Custom2 = 5,
  ThemeOnly = 6,
}

/**
 * The six playlists offered as buttons (music_gui.cpp:641-646,
 * `WID_M_ALL`..`WID_M_CUSTOM2`). `ThemeOnly` is never one of them — upstream
 * switches to it automatically for the title-screen menu rather than letting
 * the player pick it (music_gui.cpp:153, :287-290); this port has no
 * main-menu music state yet, so the model carries the enum member for
 * structural parity but nothing selects it.
 */
export const SELECTABLE_PLAYLISTS: readonly PlaylistId[] = [
  PlaylistId.All, PlaylistId.OldStyle, PlaylistId.NewStyle,
  PlaylistId.EzyStreet, PlaylistId.Custom1, PlaylistId.Custom2,
];

/** `STR_MUSIC_PLAYLIST_*` (lang/english.txt:713-718). */
export const PLAYLIST_NAMES: Record<PlaylistId, string> = {
  [PlaylistId.All]: 'All music',
  [PlaylistId.OldStyle]: 'Old style music',
  [PlaylistId.NewStyle]: 'New style music',
  [PlaylistId.EzyStreet]: 'Ezy Street style music',
  [PlaylistId.Custom1]: 'Custom 1',
  [PlaylistId.Custom2]: 'Custom 2',
  [PlaylistId.ThemeOnly]: 'Theme only',
};

/**
 * A uniform integer source for the shuffle, called as `rand(n)` for a result
 * in `[0, n)`. Upstream draws from `InteractiveRandom()` (music_gui.cpp:214,
 * :347) — a non-deterministic, non-sim RNG (it explicitly is not
 * `SimRandom`/`_random`, since shuffling your jukebox must not perturb replay).
 * Injectable so tests can seed it; real playback uses `defaultRandInt`.
 */
export type RandIntFn = (n: number) => number;

const defaultRandInt: RandIntFn = (n) => Math.floor(Math.random() * n);

type PlaylistMap = Record<PlaylistId, MusicTrack[]>;

/** `MusicSystem::BuildPlaylists` (music_gui.cpp:103-141). */
function buildStandardPlaylists(
  catalogue: readonly MusicTrack[],
  custom1: readonly number[],
  custom2: readonly number[],
): PlaylistMap {
  const lists: PlaylistMap = {
    [PlaylistId.All]: [], [PlaylistId.OldStyle]: [], [PlaylistId.NewStyle]: [],
    [PlaylistId.EzyStreet]: [], [PlaylistId.Custom1]: [], [PlaylistId.Custom2]: [],
    [PlaylistId.ThemeOnly]: [],
  };
  const styleLists = [PlaylistId.OldStyle, PlaylistId.NewStyle, PlaylistId.EzyStreet];
  for (const track of catalogue) {
    // Theme song (index 0) only ever goes on the theme-only playlist
    // (music_gui.cpp:118-119); everything else also joins "All" plus its class.
    if (track.catalogueIndex === 0) {
      lists[PlaylistId.ThemeOnly].push(track);
      continue;
    }
    lists[PlaylistId.All].push(track);
    const style = Math.floor((track.catalogueIndex - 1) / NUM_SONGS_CLASS);
    const styleList = styleLists[style];
    if (styleList !== undefined) lists[styleList].push(track);
  }

  // Custom playlist slots are 1-based, 0 = unused (music_gui.cpp:130-140,
  // :443-444 for the inverse mapping when a custom playlist is saved back).
  const byIndex = new Map(catalogue.map((t) => [t.catalogueIndex, t]));
  for (const [slots, pl] of [[custom1, PlaylistId.Custom1], [custom2, PlaylistId.Custom2]] as const) {
    for (const slot of slots) {
      if (slot <= 0 || slot > NUM_SONGS_AVAILABLE) continue;
      const track = byIndex.get(slot - 1);
      if (track) lists[pl].push(track);
    }
  }
  return lists;
}

/**
 * `MusicSystem` (music_gui.cpp:40-97), trimmed to what the window drives.
 * With an empty catalogue (no soundfont installed) every standard playlist
 * builds empty and `current()` returns null — the same "nothing to play"
 * shape upstream gets from a music set with `num_available == 0`
 * (music_gui.cpp:686, :761-762), not a special case this port invented.
 */
export class MusicPlaylistModel {
  private readonly standard: PlaylistMap;
  readonly catalogue: readonly MusicTrack[];
  active: MusicTrack[] = [];
  selected: PlaylistId = PlaylistId.All;
  shuffleOn = false;
  private position = 0;

  constructor(
    catalogue: readonly MusicTrack[] = [],
    custom1: readonly number[] = [],
    custom2: readonly number[] = [],
  ) {
    this.catalogue = catalogue;
    this.standard = buildStandardPlaylists(catalogue, custom1, custom2);
    this.changePlaylist(PlaylistId.All);
  }

  /**
   * `MusicSystem::ChangePlaylist` (music_gui.cpp:147-164), trimmed of the
   * `GM_MENU` branch — there is no main-menu music mode here yet — and of the
   * "start playing" side effect, which the window triggers explicitly via the
   * play button rather than as a side effect of switching lists.
   */
  changePlaylist(pl: PlaylistId, rand: RandIntFn = defaultRandInt): void {
    this.selected = pl;
    this.active = [...this.standard[pl]];
    this.position = 0;
    if (this.shuffleOn) this.shuffleActive(rand);
  }

  /**
   * `MusicSystem::Shuffle` / `Unshuffle` (music_gui.cpp:207-236): both rebuild
   * `active` from the unshuffled standard list and re-find the current song's
   * new position, so toggling shuffle never loses your place — the one
   * function covers both directions since only the middle shuffle step
   * differs.
   */
  setShuffle(on: boolean, rand: RandIntFn = defaultRandInt): void {
    const current = this.active[this.position]?.catalogueIndex;
    this.shuffleOn = on;
    this.active = [...this.standard[this.selected]];
    if (on) this.shuffleActive(rand);
    if (current !== undefined) {
      const i = this.active.findIndex((t) => t.catalogueIndex === current);
      if (i >= 0) this.position = i;
    }
  }

  /** Forward Fisher-Yates, exactly upstream's shape (music_gui.cpp:213-216). */
  private shuffleActive(rand: RandIntFn): void {
    for (let i = 0; i < this.active.length; i++) {
      const j = i + rand(this.active.length - i);
      const a = this.active[i]!;
      const b = this.active[j]!;
      this.active[i] = b;
      this.active[j] = a;
    }
  }

  /**
   * `MusicSystem::ChangePlaylistPosition` (music_gui.cpp:413-422), inlined
   * into `next`/`prev` since nothing else calls it with an arbitrary offset.
   */
  private move(ofs: number): void {
    if (this.active.length === 0) {
      this.position = 0;
      return;
    }
    let p = this.position + ofs;
    while (p >= this.active.length) p -= this.active.length;
    while (p < 0) p += this.active.length;
    this.position = p;
  }

  /** `MusicSystem::Next` sans the auto-replay side effect (music_gui.cpp:267-273). */
  next(): void { this.move(1); }
  /** `MusicSystem::Prev` sans the auto-replay side effect (music_gui.cpp:276-282). */
  prev(): void { this.move(-1); }

  /** `MusicSystem::GetCurrentSong`, minus the dummy-entry fallback (music_gui.cpp:309-313) — null reads more plainly here than a zeroed struct. */
  current(): MusicTrack | null { return this.active[this.position] ?? null; }
  currentPosition(): number { return this.position; }

  /**
   * Jump directly to a position in `active` — upstream has no equivalent (its
   * main window has no clickable list; only the track-selection *editor*
   * clicks tracks, and those clicks add/remove rather than seek). This is the
   * hook the browsing window (`window_music.ts`) uses for "click a track to
   * make it current".
   */
  seekToPosition(index: number): void {
    if (index >= 0 && index < this.active.length) this.position = index;
  }

  /** `MusicSystem::IsCustomPlaylist` (music_gui.cpp:316-319). */
  isCustom(): boolean {
    return this.selected === PlaylistId.Custom1 || this.selected === PlaylistId.Custom2;
  }

  /**
   * `MusicSystem::PlaylistAdd` (music_gui.cpp:326-358): append from the full
   * catalogue onto the selected custom playlist, and into `active` — at a
   * random position if shuffled, else at the end.
   */
  addToCustom(catalogueIndex: number, rand: RandIntFn = defaultRandInt): void {
    if (!this.isCustom()) return;
    const track = this.catalogue.find((t) => t.catalogueIndex === catalogueIndex);
    if (!track) return;
    if (this.standard[this.selected].length >= NUM_SONGS_PLAYLIST) return;
    this.standard[this.selected].push(track);

    if (this.active.length === 0) {
      this.active.push(track);
    } else if (this.shuffleOn) {
      const pos = rand(this.active.length + 1);
      this.active.splice(pos, 0, track);
      if (pos <= this.position) this.position++;
    } else {
      this.active.push(track);
    }
  }

  /**
   * `MusicSystem::PlaylistRemove` (music_gui.cpp:364-392), simplified: this
   * removes by position in `active` from both `active` and the underlying
   * custom list, and keeps `position` pointing at the same song rather than
   * reproducing upstream's iterator-distance restart check (its purpose —
   * "reload if you deleted what's currently playing" — is left to the caller,
   * which already re-reads `current()` after every model call).
   */
  removeFromActive(activeIndex: number): void {
    if (!this.isCustom()) return;
    if (activeIndex < 0 || activeIndex >= this.active.length) return;
    const track = this.active[activeIndex]!;
    this.active.splice(activeIndex, 1);

    const list = this.standard[this.selected];
    const removeAt = this.shuffleOn
      ? list.findIndex((t) => t.catalogueIndex === track.catalogueIndex)
      : (activeIndex < list.length ? activeIndex : -1);
    if (removeAt >= 0) list.splice(removeAt, 1);

    if (activeIndex < this.position) this.position--;
    else if (this.position >= this.active.length) this.position = Math.max(0, this.active.length - 1);
  }

  /** `MusicSystem::PlaylistClear` (music_gui.cpp:398-406). */
  clearCustom(): void {
    if (!this.isCustom()) return;
    this.standard[this.selected] = [];
    this.changePlaylist(this.selected);
  }

  /** The custom playlist's catalogue-index slots, 1-based, for persistence (`SaveCustomPlaylist`, music_gui.cpp:428-446) — the caller decides where "settings" lives here (there is no openttd.cfg). */
  customSlots(pl: PlaylistId.Custom1 | PlaylistId.Custom2): number[] {
    return this.standard[pl].map((t) => t.catalogueIndex + 1);
  }
}
