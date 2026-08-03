/**
 * Q5: the `MusicSource` J2 was built against and never given.
 *
 * J2 shipped the jukebox — playlist model, window, volume, shuffle — with a
 * `MusicPlayer.setSource(...)` seam and nothing to plug into it, because the
 * music set was in the "owner-provided assets" bucket. `tools/fetch-assets.mjs
 * --only msx` now fetches OpenMSX (GPLv2), so the seam has a source.
 *
 * Two things this deliberately does **not** do:
 *
 * 1. **It does not synthesise.** A `.mid` is notation — note-on, note-off,
 *    program change — not audio. Turning it into sound needs a synthesiser
 *    with an instrument bank, and a General MIDI soundfont is tens of
 *    megabytes against OpenMSX's 140 KB. So this source delivers *track
 *    bytes*, which is exactly what `MusicSource.fetchTrack` promises, and the
 *    synth stays a separate concern.
 * 2. **It does not parse MIDI.** The `.obm` catalogue tells us which file is
 *    which track; the bytes are handed on untouched.
 *
 * Upstream: `src/base_media_music.h:29-32` (MusicTrackType — the set is
 * standard MIDI or MPS), `src/music/*` (the platform drivers that play it).
 */

import type { MusicSource } from './music_player';

/** Where `tools/fetch-assets.mjs --only msx` writes the music set. */
export const DEFAULT_MSX_DIR = 'assets/openmsx';

/**
 * The `[files]` section of a base-set `.obm`, in catalogue order.
 *
 * The keys are upstream's own slot names — `theme`, then `old_0..9`,
 * `new_0..9`, `ezy_0..9` — and that order **is** the catalogue index order the
 * playlist model uses (`music_playlist.ts:26-28`: index 0 is always the theme).
 */
export const OBM_SLOT_ORDER: readonly string[] = [
  'theme',
  ...Array.from({ length: 10 }, (_, i) => `old_${i}`),
  ...Array.from({ length: 10 }, (_, i) => `new_${i}`),
  ...Array.from({ length: 10 }, (_, i) => `ezy_${i}`),
];

/**
 * Parse a base-set metadata file's `[files]` section into catalogue order.
 *
 * The format is an INI-ish `key = value` per line inside `[section]` headers;
 * we want exactly one section and can ignore the rest (`[metadata]` is 50
 * lines of translated descriptions, `[md5s]` is checksums we do not verify —
 * we did not download over an untrusted channel and a corrupt file fails to
 * parse as MIDI anyway).
 *
 * Returns a sparse array indexed by catalogue slot: a set missing a slot leaves
 * a hole rather than shifting everything after it, which would silently
 * misname every later track.
 */
export function parseObmFiles(text: string): (string | undefined)[] {
  const byKey = new Map<string, string>();
  let inFiles = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('[')) {
      inFiles = line.toLowerCase() === '[files]';
      continue;
    }
    if (!inFiles || line === '' || line.startsWith(';')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    byKey.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return OBM_SLOT_ORDER.map((slot) => byKey.get(slot));
}

/**
 * A `MusicSource` over a fetched OpenMSX directory.
 *
 * `load` is separate from the constructor because fetching is async and
 * `MusicSource.fetchTrack` is not — the tracks are pulled once, up front, and
 * held. The whole set is 140 KB, so this is cheaper than the bookkeeping a
 * lazy per-track fetch would need behind a synchronous interface.
 */
export class OpenMsxMusicSource implements MusicSource {
  private readonly tracks = new Map<number, Uint8Array>();
  private names: (string | undefined)[] = [];

  /** How many tracks actually loaded (0 before `load`, or if the set is absent). */
  get trackCount(): number {
    return this.tracks.size;
  }

  /** The filename for a catalogue slot, if the `.obm` named one. */
  fileNameFor(catalogueIndex: number): string | undefined {
    return this.names[catalogueIndex];
  }

  /**
   * Fetch the `.obm` and every track it names.
   *
   * Returns the number of tracks loaded. Zero is not an error: a clone that has
   * not run the fetcher has no `assets/openmsx/`, and the jukebox must keep
   * reporting "not installed" rather than breaking — which is what J2's
   * `not-installed` status is for.
   */
  async load(dir = DEFAULT_MSX_DIR): Promise<number> {
    try {
      const obm = await fetch(`${dir}/openmsx.obm`);
      if (!obm.ok) return 0;
      this.names = parseObmFiles(await obm.text());
    } catch {
      return 0;
    }

    // Sequential rather than parallel: 31 small files, and a burst of 31
    // concurrent fetches on a cold cache is worse for time-to-first-track than
    // the loop is.
    for (let i = 0; i < this.names.length; i++) {
      const file = this.names[i];
      if (!file) continue;
      try {
        const res = await fetch(`${dir}/${file}`);
        if (!res.ok) continue;
        this.tracks.set(i, new Uint8Array(await res.arrayBuffer()));
      } catch {
        // One missing track is not a broken set — the rest still play.
      }
    }
    return this.tracks.size;
  }

  /**
   * `MusicSource.fetchTrack`: the track's raw bytes, or null when this source
   * has nothing for that slot — which `MusicPlayer` reads as `not-installed`
   * rather than an error, exactly as its contract says.
   */
  fetchTrack = (catalogueIndex: number): Uint8Array | null =>
    this.tracks.get(catalogueIndex) ?? null;
}

/**
 * A standard MIDI file starts with an `MThd` header chunk
 * (`base_media_music.h:29-32` — the set is SMF or MPS).
 *
 * Used by the QA driver to assert the bytes we hand the player are actually
 * playable notation, which is the strongest check available without a synth.
 */
export function isStandardMidi(buf: Uint8Array): boolean {
  return buf.length >= 4
    && buf[0] === 0x4d && buf[1] === 0x54 && buf[2] === 0x68 && buf[3] === 0x64;
}
