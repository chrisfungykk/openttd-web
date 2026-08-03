/**
 * Q5 — audio goes live: the OpenSFX catalogue `AudioBus.loadCatalogue` was
 * built for and never given, and the OpenMSX track set behind J2's
 * `MusicSource` seam.
 *
 * Everything here is pure: the parsers, the catalogue mapping, and the
 * player's status contract. The asset-backed half — does the *browser* fetch
 * 13 MB of OpenSFX and decode it, does the jukebox end up with 31 real tracks
 * — lives in `tools/qa-q5.mjs`, because it needs a browser and the assets are
 * gitignored. A vitest that read them would fail on a fresh clone.
 */

import { describe, expect, it } from 'vitest';
import {
  OBM_SLOT_ORDER, OpenMsxMusicSource, isStandardMidi, parseObmFiles,
} from '../../src/audio/music_source';
import { MusicPlayer } from '../../src/audio/music_player';

describe('the .obm catalogue mapping', () => {
  it('has 31 slots: the theme, then three ten-track playlists', () => {
    expect(OBM_SLOT_ORDER).toHaveLength(31);
    expect(OBM_SLOT_ORDER[0]).toBe('theme'); // index 0 is always the theme
    expect(OBM_SLOT_ORDER[1]).toBe('old_0');
    expect(OBM_SLOT_ORDER[30]).toBe('ezy_9');
  });

  it('reads only the [files] section', () => {
    const text = [
      '[metadata]',
      'name = OpenMSX',
      'theme = not_this_one.mid',
      '[files]',
      'theme =  tttheme2.mid',
      'old_0 =  keep_on_rolling.mid',
      '[md5s]',
      'theme = deadbeef',
    ].join('\n');
    const files = parseObmFiles(text);
    expect(files[0]).toBe('tttheme2.mid');
    expect(files[1]).toBe('keep_on_rolling.mid');
  });

  it('leaves a hole for a missing slot rather than shifting later tracks', () => {
    // Shifting would silently misname every track after the gap, which is the
    // kind of bug that looks like "the jukebox plays the wrong song".
    const files = parseObmFiles('[files]\ntheme = a.mid\nold_1 = c.mid\n');
    expect(files[0]).toBe('a.mid');
    expect(files[1]).toBeUndefined(); // old_0 absent
    expect(files[2]).toBe('c.mid'); // old_1 still at its own index
  });

  it('tolerates comments, blank lines and stray text', () => {
    const files = parseObmFiles('[files]\n\n; a comment\ntheme = a.mid\ngarbage\n');
    expect(files[0]).toBe('a.mid');
  });

});

describe('MIDI detection', () => {
  it('recognises an MThd header', () => {
    expect(isStandardMidi(new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6]))).toBe(true);
  });

  it('rejects anything else, including a short buffer', () => {
    expect(isStandardMidi(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBe(false); // RIFF
    expect(isStandardMidi(new Uint8Array([0x4d, 0x54]))).toBe(false);
    expect(isStandardMidi(new Uint8Array())).toBe(false);
  });

});

describe('OpenMsxMusicSource degrades rather than breaking', () => {
  it('reports no tracks before load, and fetches nothing', () => {
    const src = new OpenMsxMusicSource();
    expect(src.trackCount).toBe(0);
    expect(src.fetchTrack(0)).toBeNull();
  });

  it('an absent asset directory loads zero tracks, not an error', async () => {
    // A clone that has not run the fetcher: `fetch` is undefined or the path
    // 404s. Either way the jukebox must keep saying "not installed".
    const src = new OpenMsxMusicSource();
    const n = await src.load('assets/definitely-not-here');
    expect(n).toBe(0);
  });

  it('an unsourced player reports not-installed, which is the point of that status', () => {
    const player = new MusicPlayer();
    expect(player.play({ catalogueIndex: 0, trackNr: 1, name: 'Theme' }))
      .toBe('not-installed');
    expect(player.statusText).toBe('No music files installed');
  });

  it('a source with nothing for a slot also reads as not-installed, not error', () => {
    // The distinction J2 built deliberately: absence is expected, an exception
    // is a fault.
    const player = new MusicPlayer();
    player.setSource({ fetchTrack: () => null });
    expect(player.play({ catalogueIndex: 5, trackNr: 6, name: 'x' })).toBe('not-installed');
  });

  it('a throwing source reads as error', () => {
    const player = new MusicPlayer();
    player.setSource({ fetchTrack: () => { throw new Error('boom'); } });
    expect(player.play({ catalogueIndex: 0, trackNr: 1, name: 'x' })).toBe('error');
  });

  it('a source that returns bytes plays', () => {
    const player = new MusicPlayer();
    player.setSource({ fetchTrack: () => new Uint8Array([0x4d, 0x54, 0x68, 0x64]) });
    expect(player.play({ catalogueIndex: 0, trackNr: 1, name: 'x' })).toBe('playing');
  });
});
