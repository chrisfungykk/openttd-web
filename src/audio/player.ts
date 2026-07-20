/**
 * WebAudio sound player — P17d. Browser-tier wiring on top of the pure PCM decode
 * (pcm.ts). Not unit-tested (needs a real AudioContext); the conversion it relies on
 * is tested in test/audio.
 */

import type { SoundEntry } from '../sim/sound';
import { buildAudioBuffer } from './pcm';

export class SoundPlayer {
  private readonly ctx: AudioContext;
  private readonly cache = new Map<number, AudioBuffer>();

  constructor(ctx: AudioContext = new AudioContext()) {
    this.ctx = ctx;
  }

  /** Decode a sound into an AudioBuffer (cached by slot id). */
  prepare(slot: number, entry: SoundEntry): AudioBuffer {
    let buf = this.cache.get(slot);
    if (!buf) {
      buf = buildAudioBuffer(entry, this.ctx) as AudioBuffer;
      this.cache.set(slot, buf);
    }
    return buf;
  }

  /** Play a prepared slot at the given volume (0..1). */
  play(slot: number, volume = 1): void {
    const buffer = this.cache.get(slot);
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
  }

  /** Resume the context after a user gesture (browsers autosuspend). */
  resume(): Promise<void> {
    return this.ctx.resume();
  }
}
