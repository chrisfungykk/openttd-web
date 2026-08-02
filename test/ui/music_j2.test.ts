/**
 * J2 (Roadmap v5, jukebox scaffold): the playlist model (`../../src/audio/
 * music_playlist.ts`, ported from `MusicSystem`, music_gui.cpp:40-422), the
 * music-volume setting's persistence/fallback (`../../src/audio/
 * music_settings.ts`, same shape as J1's effects volume), and that
 * `MusicPlayer` (`../../src/audio/music_player.ts`) tells "no soundfont
 * installed" apart from "playback broke" without ever throwing.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  MusicPlaylistModel, PlaylistId, SELECTABLE_PLAYLISTS, PLAYLIST_NAMES,
  NUM_SONGS_CLASS, NUM_SONGS_AVAILABLE, NUM_SONGS_PLAYLIST,
  type MusicTrack, type RandIntFn,
} from '../../src/audio/music_playlist';
import {
  loadMusicVolume, saveMusicVolume, musicVolumeGain,
  MIN_MUSIC_VOLUME, MAX_MUSIC_VOLUME, DEFAULT_MUSIC_VOLUME,
} from '../../src/audio/music_settings';
import { MusicPlayer } from '../../src/audio/music_player';

// ---- shared test catalogue ----
// catalogueIndex 0 is the theme song; 1 and 2 fall in the "old style" class
// (indices 1..10, base_media_music.h:16 NUM_SONGS_CLASS=10); 11 is "new
// style" (11..20); 21 is "ezy street" (21..30) — music_gui.cpp:124-125's
// `(i - 1) / NUM_SONGS_CLASS` classification.
const track = (catalogueIndex: number, trackNr: number, name: string): MusicTrack => (
  { catalogueIndex, trackNr, name }
);
const catalogue: MusicTrack[] = [
  track(0, 0, 'Theme'),
  track(1, 1, 'Old A'),
  track(2, 2, 'Old B'),
  track(11, 3, 'New A'),
  track(21, 4, 'Ezy A'),
];

describe('music constants (base_media_music.h:16-23)', () => {
  it('matches the upstream track-count layout', () => {
    expect(NUM_SONGS_CLASS).toBe(10);
    expect(NUM_SONGS_AVAILABLE).toBe(31); // theme + 3 classes * 10
    expect(NUM_SONGS_PLAYLIST).toBe(32);
  });

  it('offers exactly the six selectable playlists, never theme-only (music_gui.cpp:641-646)', () => {
    expect(SELECTABLE_PLAYLISTS).toEqual([
      PlaylistId.All, PlaylistId.OldStyle, PlaylistId.NewStyle,
      PlaylistId.EzyStreet, PlaylistId.Custom1, PlaylistId.Custom2,
    ]);
    expect(SELECTABLE_PLAYLISTS).not.toContain(PlaylistId.ThemeOnly);
    expect(PLAYLIST_NAMES[PlaylistId.ThemeOnly]).toBeDefined();
  });
});

describe('MusicPlaylistModel: BuildPlaylists (music_gui.cpp:103-141)', () => {
  it('sorts the catalogue into All / style classes / theme-only, excluding the theme from All', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 2, 11, 21]);

    m.changePlaylist(PlaylistId.OldStyle);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 2]);

    m.changePlaylist(PlaylistId.NewStyle);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([11]);

    m.changePlaylist(PlaylistId.EzyStreet);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([21]);
  });

  it('builds a custom playlist from 1-based slots, skipping zero/out-of-range (music_gui.cpp:130-140)', () => {
    const m = new MusicPlaylistModel(catalogue, [2, 0, 12, 999], []);
    m.changePlaylist(PlaylistId.Custom1);
    // slot 2 -> catalogueIndex 1, slot 12 -> catalogueIndex 11; 0 and 999 are skipped.
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 11]);
    expect(m.isCustom()).toBe(true);
  });

  it('starts on the "All" playlist and reports non-custom for the standard ones', () => {
    const m = new MusicPlaylistModel(catalogue);
    expect(m.selected).toBe(PlaylistId.All);
    expect(m.isCustom()).toBe(false);
  });

  it('an empty catalogue (no soundfont) builds every playlist empty, not throwing', () => {
    const m = new MusicPlaylistModel();
    for (const pl of SELECTABLE_PLAYLISTS) {
      m.changePlaylist(pl);
      expect(m.active).toEqual([]);
      expect(m.current()).toBeNull();
    }
  });
});

describe('MusicPlaylistModel: next/prev wrapping (music_gui.cpp:413-422)', () => {
  it('wraps forward past the end back to the start', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All); // [1, 2, 11, 21]
    expect(m.currentPosition()).toBe(0);
    m.next(); m.next(); m.next();
    expect(m.currentPosition()).toBe(3);
    m.next();
    expect(m.currentPosition()).toBe(0);
  });

  it('wraps backward past the start back to the end', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All);
    m.prev();
    expect(m.currentPosition()).toBe(3);
    expect(m.current()?.catalogueIndex).toBe(21);
  });

  it('is a no-op (stays at 0) on an empty playlist rather than throwing', () => {
    const m = new MusicPlaylistModel();
    expect(() => { m.next(); m.prev(); }).not.toThrow();
    expect(m.currentPosition()).toBe(0);
    expect(m.current()).toBeNull();
  });

  it('seekToPosition jumps directly and ignores an out-of-range index', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All);
    m.seekToPosition(2);
    expect(m.current()?.catalogueIndex).toBe(11);
    m.seekToPosition(99);
    expect(m.current()?.catalogueIndex).toBe(11); // unchanged
  });
});

/**
 * A tiny seeded PRNG (mulberry32) purely for these tests — the model takes
 * any `RandIntFn`, and production code defaults to `Math.random`; upstream's
 * shuffle draws from `InteractiveRandom()` (music_gui.cpp:214), a
 * non-deterministic source we're deliberately not reproducing bit-for-bit
 * here, only its Fisher-Yates *shape*.
 */
function seededRandInt(seed: number): RandIntFn {
  let s = seed >>> 0;
  return (n: number): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(r * n);
  };
}

describe('MusicPlaylistModel: shuffle (music_gui.cpp:207-236)', () => {
  it('is deterministic given the same seed: two independent runs match', () => {
    const a = new MusicPlaylistModel(catalogue);
    const b = new MusicPlaylistModel(catalogue);
    a.changePlaylist(PlaylistId.All);
    b.changePlaylist(PlaylistId.All);
    a.setShuffle(true, seededRandInt(1234));
    b.setShuffle(true, seededRandInt(1234));
    expect(a.active.map((t) => t.catalogueIndex)).toEqual(b.active.map((t) => t.catalogueIndex));
  });

  it('a shuffled active list stays a permutation of the unshuffled one', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All);
    const before = m.active.map((t) => t.catalogueIndex).sort();
    m.setShuffle(true, seededRandInt(7));
    const after = m.active.map((t) => t.catalogueIndex).sort();
    expect(after).toEqual(before);
    expect(m.shuffleOn).toBe(true);
  });

  it('different seeds can produce different orders', () => {
    const a = new MusicPlaylistModel(catalogue);
    const b = new MusicPlaylistModel(catalogue);
    a.changePlaylist(PlaylistId.All);
    b.changePlaylist(PlaylistId.All);
    a.setShuffle(true, seededRandInt(1));
    b.setShuffle(true, seededRandInt(999));
    expect(a.active.map((t) => t.catalogueIndex))
      .not.toEqual(b.active.map((t) => t.catalogueIndex));
  });

  it('re-finds the current song\'s new position on shuffle/unshuffle so playback position tracks the same track', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All); // [1, 2, 11, 21]
    m.seekToPosition(2); // catalogueIndex 11
    m.setShuffle(true, seededRandInt(42));
    expect(m.current()?.catalogueIndex).toBe(11);
    m.setShuffle(false);
    expect(m.current()?.catalogueIndex).toBe(11);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 2, 11, 21]); // back to build order
  });

  it('shuffling an empty playlist does not throw', () => {
    const m = new MusicPlaylistModel();
    expect(() => m.setShuffle(true, seededRandInt(5))).not.toThrow();
    expect(m.active).toEqual([]);
  });
});

describe('MusicPlaylistModel: custom playlist editing (music_gui.cpp:326-406)', () => {
  it('add/remove/clear only apply to a custom playlist', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.All);
    m.addToCustom(1); // no-op: All is not custom
    expect(m.active.length).toBe(4);
  });

  it('appends into the selected custom playlist and its active list', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.Custom1);
    expect(m.active).toEqual([]);
    m.addToCustom(1);
    m.addToCustom(21);
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 21]);
    expect(m.customSlots(PlaylistId.Custom1)).toEqual([2, 22]); // 1-based slots
  });

  it('removes by active-list position, and clear empties both lists', () => {
    const m = new MusicPlaylistModel(catalogue);
    m.changePlaylist(PlaylistId.Custom1);
    m.addToCustom(1);
    m.addToCustom(2);
    m.addToCustom(21);
    m.removeFromActive(1); // drop catalogueIndex 2
    expect(m.active.map((t) => t.catalogueIndex)).toEqual([1, 21]);
    m.clearCustom();
    expect(m.active).toEqual([]);
    expect(m.customSlots(PlaylistId.Custom1)).toEqual([]);
  });
});

// ---- volume persistence (mirrors test/app/audio_j1.test.ts's effects-volume suite) ----

// No jsdom is configured for this suite, so `localStorage` is not a global by
// default; install the same minimal fake the other app-layer suites use.
function installStorage(): Map<string, string> {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
  return data;
}

describe('music-volume setting (music_settings.ts, multimedia_settings.ini:111-119)', () => {
  beforeEach(() => {
    installStorage();
  });

  it('defaults to 50 with nothing stored', () => {
    expect(MIN_MUSIC_VOLUME).toBe(0);
    expect(MAX_MUSIC_VOLUME).toBe(127);
    expect(DEFAULT_MUSIC_VOLUME).toBe(50);
    expect(loadMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
  });

  it('round-trips a saved value, truncating a fractional one', () => {
    saveMusicVolume(77.8);
    expect(loadMusicVolume()).toBe(77);
  });

  it('falls back to the default for a garbage or out-of-range stored value', () => {
    localStorage.setItem('ottd:musicVolume', 'nope');
    expect(loadMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
    localStorage.setItem('ottd:musicVolume', '-1');
    expect(loadMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
    localStorage.setItem('ottd:musicVolume', '128');
    expect(loadMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
  });

  it('falls back to the default when storage is unavailable (private mode)', () => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: () => { throw new Error('storage disabled'); },
      setItem: () => { throw new Error('storage disabled'); },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;
    expect(loadMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
    expect(() => saveMusicVolume(90)).not.toThrow();
  });

  it('maps the 0-127 setting onto a 0..1 gain, clamped', () => {
    expect(musicVolumeGain(0)).toBe(0);
    expect(musicVolumeGain(127)).toBe(1);
    expect(musicVolumeGain(-50)).toBe(0);
    expect(musicVolumeGain(500)).toBe(1);
  });
});

// ---- MusicPlayer: "not installed" vs "broken", never throwing ----

describe('MusicPlayer: playback wiring degrades cleanly with no soundfont', () => {
  it('reports not-installed with no source wired at all', () => {
    const p = new MusicPlayer();
    expect(p.currentStatus).toBe('not-installed');
    expect(p.play(catalogue[1]!)).toBe('not-installed');
    expect(p.statusText).toBe('No music files installed');
  });

  it('reports not-installed for a null track (nothing selected), even with a source wired', () => {
    const p = new MusicPlayer();
    p.setSource({ fetchTrack: () => new Uint8Array([1]) });
    expect(p.play(null)).toBe('not-installed');
  });

  it('reports not-installed when a wired source has nothing for this track (partial soundfont)', () => {
    const p = new MusicPlayer();
    p.setSource({ fetchTrack: () => null });
    expect(p.play(catalogue[1]!)).toBe('not-installed');
  });

  it('reports playing once a wired source actually produces the track', () => {
    const p = new MusicPlayer();
    p.setSource({ fetchTrack: () => new Uint8Array([0x4d, 0x54, 0x68, 0x64]) });
    expect(p.play(catalogue[1]!)).toBe('playing');
    expect(p.statusText).toBe('Playing');
  });

  it('reports error (not not-installed) when a wired source throws — "broken" is distinct from "absent"', () => {
    const p = new MusicPlayer();
    p.setSource({ fetchTrack: () => { throw new Error('corrupt entry'); } });
    expect(() => p.play(catalogue[1]!)).not.toThrow();
    expect(p.play(catalogue[1]!)).toBe('error');
    expect(p.statusText).toBe('Music playback failed');
  });

  it('stop() reflects whether a source is wired', () => {
    const p = new MusicPlayer();
    p.stop();
    expect(p.currentStatus).toBe('not-installed');
    p.setSource({ fetchTrack: () => new Uint8Array([1]) });
    p.stop();
    expect(p.currentStatus).toBe('stopped');
  });

  it('unwiring a source resets to not-installed', () => {
    const p = new MusicPlayer();
    p.setSource({ fetchTrack: () => new Uint8Array([1]) });
    p.play(catalogue[1]!);
    expect(p.currentStatus).toBe('playing');
    p.setSource(null);
    expect(p.currentStatus).toBe('not-installed');
  });
});
