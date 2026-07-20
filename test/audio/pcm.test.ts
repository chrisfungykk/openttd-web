/**
 * WebAudio PCM conversion (P17d). The decoded-sound → float pipeline is pure and
 * tested here; the AudioContext-backed player is browser-tier.
 */

import { describe, expect, it } from 'vitest';
import { buildAudioBuffer, pcmToFloat32, type AudioBufferLike, type AudioContextLike } from '../../src/audio/pcm';
import type { SoundEntry } from '../../src/sim/sound';

const entry = (bits: 8 | 16, bytes: number[], channels = 1, rate = 11025): SoundEntry => ({
  channels,
  rate,
  bitsPerSample: bits,
  pcm: new Uint8Array(bytes),
});

describe('pcmToFloat32', () => {
  it('8-bit signed samples → [-1, 1]', () => {
    const f = pcmToFloat32(entry(8, [0x80, 0x00, 0x7f])); // -128, 0, 127
    expect(f[0]).toBe(-1);
    expect(f[1]).toBe(0);
    expect(f[2]).toBeCloseTo(127 / 128, 6);
  });

  it('16-bit little-endian samples → [-1, 1]', () => {
    const f = pcmToFloat32(entry(16, [0x00, 0x00, 0xff, 0x7f, 0x00, 0x80])); // 0, 32767, -32768
    expect(f[0]).toBe(0);
    expect(f[1]).toBeCloseTo(32767 / 32768, 6);
    expect(f[2]).toBe(-1);
  });
});

describe('buildAudioBuffer', () => {
  it('creates a mono buffer with the converted samples', () => {
    const calls: Array<{ channels: number; length: number; rate: number }> = [];
    const ctx: AudioContextLike = {
      createBuffer(channels, length, rate): AudioBufferLike {
        calls.push({ channels, length, rate });
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      },
    };
    const e = entry(8, [0x80, 0x00, 0x7f], 1, 11025);
    const buf = buildAudioBuffer(e, ctx);
    expect(calls[0]).toEqual({ channels: 1, length: 3, rate: 11025 });
    expect([...buf.getChannelData(0)]).toEqual([...pcmToFloat32(e)]);
  });
});
