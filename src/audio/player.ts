/**
 * WebAudio sound player — P17d, wired to the sim-event bus by J1. Browser-tier
 * wiring on top of the pure PCM decode (pcm.ts). Not unit-tested itself (needs a
 * real AudioContext); the conversion it relies on is tested in test/audio, and
 * the J1 bus (audio/bus.ts) that drives it is tested against a fake in
 * test/app/audio_j1.test.ts.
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

  /**
   * Play a prepared slot at the given volume (0..1) and stereo pan (-1..1,
   * 0 = center). J1: pan is the browser-tier stand-in for `MxSetChannelVolume`'s
   * panning argument (sound.cpp:119) — upstream's mixer takes pan and volume
   * together; WebAudio wants them as separate nodes, gain feeding a panner.
   */
  play(slot: number, volume = 1, pan = 0): void {
    const buffer = this.cache.get(slot);
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(gain);
    gain.connect(panner);
    panner.connect(this.ctx.destination);
    source.start();
  }

  /** Resume the context after a user gesture (browsers autosuspend). */
  resume(): Promise<void> {
    return this.ctx.resume();
  }
}
