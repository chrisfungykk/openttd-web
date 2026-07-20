/**
 * TTD .cat catalogue + WAV decode oracle tests (P17a). Hand-built fixtures per
 * docs/spec/15-sound-cat.md (sound.cpp + soundloader_*.cpp).
 */

import { describe, expect, it } from 'vitest';
import { parseCatalogue, parseRawPcm, parseWav, readCatSample } from '../../src/sim/sound';

const u32 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];

/** Minimal PCM-8 WAV: fmt (rate 22050, mono, 8-bit) + data [0x10,0x90]. */
const WAV = [
  0x52, 0x49, 0x46, 0x46, ...u32(0), 0x57, 0x41, 0x56, 0x45, // 'RIFF' size 'WAVE'
  0x66, 0x6d, 0x74, 0x20, ...u32(16), // 'fmt ' size 16
  ...[1, 0], // format = 1 (PCM)
  ...[1, 0], // channels = 1
  ...u32(22050), // sample rate
  ...u32(0), // avg bytes/sec
  ...[0, 0], // block align
  ...[8, 0], // bits per sample
  0x64, 0x61, 0x74, 0x61, ...u32(2), // 'data' size 2
  0x10, 0x90, // pcm
];

/** Build a 2-entry .cat: sample0 raw PCM ("RAW"), sample1 WAV ("TOOT"). */
function buildCat(): { buf: Uint8Array } {
  const s0 = [3, 0x52, 0x41, 0x57, 0x00, 0x80, 0xff]; // name "RAW" + 3 raw pcm bytes
  const s1 = [4, 0x54, 0x4f, 0x4f, 0x54, ...WAV]; // name "TOOT" + WAV
  const off0 = 16; // 2 entries * 8 bytes; doubles as the count dword (16/8 = 2)
  const off1 = off0 + s0.length;
  const header = [...u32(off0), ...u32(3), ...u32(off1), ...u32(WAV.length)];
  return { buf: new Uint8Array([...header, ...s0, ...s1]) };
}

describe('.cat catalogue index', () => {
  it('reads count (÷8), format bit, and the offset/size table', () => {
    const cat = parseCatalogue(buildCat().buf);
    expect(cat.newFormat).toBe(false);
    expect(cat.entries).toEqual([
      { offset: 16, size: 3 },
      { offset: 23, size: WAV.length },
    ]);
  });

  it('detects the new-format high bit', () => {
    // count dword with bit 31 set: value (2*8) | 0x80000000
    const buf = new Uint8Array([...u32((2 * 8) | 0x80000000), ...u32(0), ...u32(0), ...u32(0), ...u32(0)]);
    expect(parseCatalogue(buf).newFormat).toBe(true);
  });
});

describe('.cat sample decode', () => {
  it('raw sample: name prefix, 11025 Hz mono 8-bit, unsigned→signed', () => {
    const cat = parseCatalogue(buildCat().buf);
    const { name, sound } = readCatSample(buildCat().buf, cat.entries[0]!, cat.newFormat);
    expect(name).toBe('RAW');
    expect(sound).toMatchObject({ channels: 1, rate: 11025, bitsPerSample: 8 });
    expect([...sound.pcm]).toEqual([0x80, 0x00, 0x7f]); // XOR 0x80
  });

  it('wav sample: RIFF walk, old-format rate forced to 11025', () => {
    const cat = parseCatalogue(buildCat().buf);
    const { name, sound } = readCatSample(buildCat().buf, cat.entries[1]!, cat.newFormat);
    expect(name).toBe('TOOT');
    expect(sound).toMatchObject({ channels: 1, rate: 11025, bitsPerSample: 8 });
    expect([...sound.pcm]).toEqual([0x90, 0x10]); // XOR 0x80
  });
});

describe('WAV / raw edge cases', () => {
  it('new-format WAV keeps its declared sample rate', () => {
    const sound = parseWav(new Uint8Array(WAV), 0, true);
    expect(sound?.rate).toBe(22050);
  });

  it('rejects non-RIFF data', () => {
    expect(parseWav(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 0, false)).toBeNull();
  });

  it('raw loader is disabled in new-format files', () => {
    expect(parseRawPcm(new Uint8Array([1, 2, 3]), 0, 3, true)).toBeNull();
  });
});
