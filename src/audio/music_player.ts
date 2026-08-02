/**
 * J2: music playback — wired but inert. The OpenMSX soundfont is licensed and
 * owner-provided (Roadmap v5's "standing gated bucket"), so there is no MIDI
 * decode pipeline in this repo yet; this class is the seam it plugs into once
 * one exists, mirroring how `../audio/bus.ts` (J1) sits between the sim-event
 * bus and `SoundPlayer` for sound effects.
 *
 * The point of shipping this now rather than waiting: `window_music.ts` and
 * the playlist model are done, tested and stable. When the soundfont drops
 * in, wiring it is `setSource(...)` with a real `MusicSource` — no window or
 * playlist code changes.
 *
 * A player must be able to tell "no music files installed" from "music is
 * broken": `not-installed` is the expected, permanent state until a source is
 * wired (or a wired source has nothing for this particular track — a partial
 * soundfont, say); `error` means a wired source threw while trying to produce
 * the track, which is a real fault worth surfacing differently.
 */

import type { MusicTrack } from './music_playlist';

/**
 * A soundfont-backed source of playable track data, once one exists. Returns
 * the track's raw bytes (an MPS/standard MIDI, per `MusicTrackType`,
 * `base_media_music.h:29-32`) or null if this source has nothing for that
 * catalogue index — distinct from throwing, which `MusicPlayer.play` treats
 * as a real failure rather than an absence.
 */
export interface MusicSource {
  fetchTrack: (catalogueIndex: number) => Uint8Array | null;
}

export type MusicStatus = 'not-installed' | 'stopped' | 'playing' | 'error';

const STATUS_TEXT: Record<MusicStatus, string> = {
  'not-installed': 'No music files installed',
  stopped: 'Stopped',
  playing: 'Playing',
  error: 'Music playback failed',
};

export class MusicPlayer {
  private source: MusicSource | null = null;
  private status: MusicStatus = 'not-installed';

  /** Wire (or unwire) a real source. Until this is called, every `play()` reports `not-installed`. */
  setSource(source: MusicSource | null): void {
    this.source = source;
    if (!source) this.status = 'not-installed';
  }

  get statusText(): string {
    return STATUS_TEXT[this.status];
  }

  /**
   * Attempt to play a track. Degrades cleanly at every step rather than
   * throwing — no track selected, no source wired, or a wired source with
   * nothing for this track all read as `not-installed`; only an actual
   * exception while fetching/decoding reads as `error`.
   */
  play(track: MusicTrack | null): MusicStatus {
    if (!track || !this.source) {
      this.status = 'not-installed';
      return this.status;
    }
    try {
      const data = this.source.fetchTrack(track.catalogueIndex);
      if (!data) {
        this.status = 'not-installed';
        return this.status;
      }
      // The decode/WebAudio-schedule step belongs here once a MIDI pipeline
      // exists; reaching this point without throwing is "now playing" in the
      // meantime — there is nothing further to fail on with data alone.
      this.status = 'playing';
    } catch {
      this.status = 'error';
    }
    return this.status;
  }

  stop(): void {
    this.status = this.source ? 'stopped' : 'not-installed';
  }

  get currentStatus(): MusicStatus {
    return this.status;
  }
}
