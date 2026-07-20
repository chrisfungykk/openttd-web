/**
 * PCM → Float32 conversion for WebAudio — P17d. Pure (unit-testable); the actual
 * AudioContext is injected so the buffer wiring can be tested with a fake.
 *
 * Consumes the decoded SoundEntry from the P17a `.cat`/WAV loader (8-bit samples are
 * already unsigned→signed via XOR 0x80; 16-bit are little-endian).
 */

import type { SoundEntry } from '../sim/sound';

/** Convert a sound's PCM bytes to normalised float samples in [-1, 1]. */
export function pcmToFloat32(entry: SoundEntry): Float32Array {
  const { pcm, bitsPerSample } = entry;
  if (bitsPerSample === 8) {
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      out[i] = ((pcm[i]! << 24) >> 24) / 128; // signed int8 / 128
    }
    return out;
  }
  // 16-bit little-endian.
  const n = pcm.length >> 1;
  const out = new Float32Array(n);
  const dv = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 2, true) / 32768;
  return out;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioContextLike {
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
}

/** Build an AudioBuffer (or compatible) from a decoded sound. Mono. */
export function buildAudioBuffer(entry: SoundEntry, ctx: AudioContextLike): AudioBufferLike {
  const samples = pcmToFloat32(entry);
  const buffer = ctx.createBuffer(entry.channels, samples.length, entry.rate);
  buffer.getChannelData(0).set(samples);
  return buffer;
}
