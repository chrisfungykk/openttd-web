/**
 * J1: wires H1's `SimEventBus` to the P17d `SoundPlayer`. This is the one place
 * that decides *whether* to make noise; `sound_map.ts` decides *which* sound,
 * `spatial.ts` decides *where it sits in the stereo field*.
 *
 * Deliberately outside src/sim (architecture constraint from the phase brief):
 * it is a subscriber the app layer drives by reading the bus, not something
 * called from inside a tick, so it cannot perturb determinism. `AudioContext`
 * itself is also why this cannot live in src/sim — that file is lint-enforced
 * against DOM/browser APIs.
 *
 * Every entry point degrades silently rather than throwing: a browser may
 * refuse an AudioContext before a user gesture, a catalogue may fail to parse,
 * a sample may be corrupt — none of that is worth interrupting the game over.
 */

import { parseCatalogue, readCatSample, type SoundCatalogue } from '../sim/sound';
import type { SimEvent } from '../app/events';
import { SoundPlayer } from './player';
import { soundForEvent } from './sound_map';
import { computePositional, type Vec3 } from './spatial';

export interface AudioBusOptions {
  /** World position of the listener (the camera), read fresh per sound. */
  getListener: () => Vec3;
  /** Camera orbit azimuth in radians (`OrbitIsoCamera.azimuth`), for pan. */
  getAzimuth: () => number;
  /** Effects-volume gain (0..1), read fresh per sound so a settings change is immediate. */
  getVolume: () => number;
  /** Tile → world position. Events without a `tile` play centered at full gain. */
  tileToWorld: (tile: number) => Vec3;
}

export class AudioBus {
  private player: SoundPlayer | null;
  private catalogue: { buf: Uint8Array; cat: SoundCatalogue } | null = null;
  private readonly decoded = new Set<number>();
  private readonly failed = new Set<number>();

  constructor(private readonly opts: AudioBusOptions) {
    try {
      this.player = new SoundPlayer();
    } catch {
      this.player = null; // no AudioContext (refused, or none in this environment)
    }
  }

  /** Parse a loaded `.cat` file's index; samples are decoded lazily per slot. */
  loadCatalogue(buf: Uint8Array): void {
    try {
      this.catalogue = { buf, cat: parseCatalogue(buf) };
    } catch {
      this.catalogue = null;
    }
  }

  /** Resume the AudioContext after a user gesture (browsers autosuspend it). */
  resume(): void {
    this.player?.resume().catch(() => { /* still no gesture, or no ctx at all */ });
  }

  /** Bound `SimEventListener` (../app/events.ts) — pass straight to `SimEventBus#on`. */
  handle = (e: SimEvent): void => {
    if (!this.player || !this.catalogue) return;
    const slot = soundForEvent(e);
    if (slot === undefined) return;
    if (!this.ensureDecoded(slot)) return;

    let pan = 0;
    let posGain = 1;
    if (e.tile !== undefined) {
      const source = this.opts.tileToWorld(e.tile);
      const p = computePositional(this.opts.getListener(), this.opts.getAzimuth(), source);
      pan = p.pan;
      posGain = p.gain;
      if (posGain <= 0) return; // beyond the audible radius
    }

    try {
      this.player.play(slot, posGain * this.opts.getVolume(), pan);
    } catch {
      /* a play() failure must not affect the sim */
    }
  };

  /** Decode-and-cache a slot on first use; remembers failures so they are not retried every call. */
  private ensureDecoded(slot: number): boolean {
    if (this.decoded.has(slot)) return true;
    if (this.failed.has(slot) || !this.catalogue) return false;
    const entry = this.catalogue.cat.entries[slot];
    if (!entry) {
      this.failed.add(slot);
      return false;
    }
    try {
      const { sound } = readCatSample(this.catalogue.buf, entry, this.catalogue.cat.newFormat);
      this.player!.prepare(slot, sound);
      this.decoded.add(slot);
      return true;
    } catch {
      this.failed.add(slot);
      return false;
    }
  }
}
