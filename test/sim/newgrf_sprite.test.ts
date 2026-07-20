/**
 * Real sprite decode oracle tests (P14d). Hand-built streams per
 * docs/spec/13-sprite-decode.md (spriteloader/grf.cpp:57-213).
 */

import { describe, expect, it } from 'vitest';
import {
  SpriteComponent,
  SpriteDecodeError,
  decodeSprite,
  decompressSpriteStream,
  spriteBpp,
  type SpriteHeader,
} from '../../src/sim/newgrf_sprite';

/** Encode raw bytes as a compressed stream of literal runs (≤127 each, no back-refs). */
function comp(bytes: number[]): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i += 127) {
    const run = Math.min(127, bytes.length - i);
    out.push(run, ...bytes.slice(i, i + run));
  }
  return new Uint8Array(out);
}

describe('sprite LZ decompression', () => {
  it('expands literal runs', () => {
    const out = decompressSpriteStream(comp([1, 2, 3, 4, 5]), 5);
    expect([...out]).toEqual([1, 2, 3, 4, 5]);
  });

  it('code 0 means a 128-byte literal run', () => {
    const bytes = Array.from({ length: 128 }, (_, i) => i & 0xff);
    const out = decompressSpriteStream(new Uint8Array([0, ...bytes]), 128);
    expect(out.length).toBe(128);
    expect(out[127]).toBe(127);
  });

  it('copies a back-reference (11-bit offset, 5-bit length)', () => {
    // literal [1,2,3] then back-ref: code=0xE8 (-24 -> size 3), offset byte 3.
    const stream = new Uint8Array([3, 1, 2, 3, 0xe8, 0x03]);
    const out = decompressSpriteStream(stream, 6);
    expect([...out]).toEqual([1, 2, 3, 1, 2, 3]);
  });

  it('bpp per component set', () => {
    expect(spriteBpp(SpriteComponent.Palette)).toBe(1);
    expect(spriteBpp(SpriteComponent.RGB)).toBe(3);
    expect(spriteBpp(SpriteComponent.RGB | SpriteComponent.Alpha)).toBe(4);
    expect(spriteBpp(SpriteComponent.RGB | SpriteComponent.Alpha | SpriteComponent.Palette)).toBe(5);
  });
});

describe('plain sprite decode', () => {
  it('8bpp palette with magic-blue transparency on index 0', () => {
    const header: SpriteHeader = { width: 2, height: 2, type: 0, colourFmt: SpriteComponent.Palette, containerVersion: 1 };
    const spr = decodeSprite(header, comp([5, 0, 7, 9]));
    expect([...spr.m]).toEqual([5, 0, 7, 9]);
    expect([...spr.a]).toEqual([0xff, 0x00, 0xff, 0xff]); // index 0 -> transparent
  });

  it('32bpp RGBA row-major', () => {
    const header: SpriteHeader = {
      width: 1,
      height: 2,
      type: 0,
      colourFmt: SpriteComponent.RGB | SpriteComponent.Alpha,
      containerVersion: 2,
    };
    const spr = decodeSprite(header, comp([10, 20, 30, 40, 50, 60, 70, 80]));
    expect([...spr.r]).toEqual([10, 50]);
    expect([...spr.g]).toEqual([20, 60]);
    expect([...spr.b]).toEqual([30, 70]);
    expect([...spr.a]).toEqual([40, 80]);
  });

  it('rejects a plain sprite that is too small', () => {
    const header: SpriteHeader = { width: 4, height: 4, type: 0, colourFmt: SpriteComponent.Palette, containerVersion: 1, decompSize: 4 };
    expect(() => decodeSprite(header, comp([1, 2, 3, 4]))).toThrow(SpriteDecodeError);
  });
});

describe('chunked sprite decode', () => {
  it('narrow form: single chunk leaves gaps transparent', () => {
    // width 4: row offset table [2,0]; chunk skip=1 length=2 last; pixels 11,22.
    const dest = [2, 0, 0x82, 0x01, 11, 22];
    const header: SpriteHeader = {
      width: 4,
      height: 1,
      type: 0x08,
      colourFmt: SpriteComponent.Palette,
      containerVersion: 2,
      decompSize: dest.length,
    };
    const spr = decodeSprite(header, comp(dest));
    expect([...spr.m]).toEqual([0, 11, 22, 0]);
    expect([...spr.a]).toEqual([0, 0xff, 0xff, 0]);
  });

  it('narrow form: two chunks in one row (non-last then last)', () => {
    // width 6: offset [2,0]; chunk1 skip0 len1 (100); chunk2 skip3 len2 last (101,102).
    const dest = [2, 0, 0x01, 0x00, 100, 0x82, 0x03, 101, 102];
    const header: SpriteHeader = {
      width: 6,
      height: 1,
      type: 0x08,
      colourFmt: SpriteComponent.Palette,
      containerVersion: 2,
      decompSize: dest.length,
    };
    const spr = decodeSprite(header, comp(dest));
    expect([...spr.m]).toEqual([100, 0, 0, 101, 102, 0]);
    expect([...spr.a]).toEqual([0xff, 0, 0, 0xff, 0xff, 0]);
  });

  it('wide form (container v2, width > 256): 4-byte chunk header', () => {
    // width 300 -> wide headers. offset [2,0]; length2 last skip5; pixels 200,201.
    const dest = [2, 0, /*h0*/ 2, /*h1*/ 0x80, /*h2*/ 5, /*h3*/ 0, 200, 201];
    const header: SpriteHeader = {
      width: 300,
      height: 1,
      type: 0x08,
      colourFmt: SpriteComponent.Palette,
      containerVersion: 2,
      decompSize: dest.length,
    };
    const spr = decodeSprite(header, comp(dest));
    expect(spr.m[5]).toBe(200);
    expect(spr.m[6]).toBe(201);
    expect(spr.a[5]).toBe(0xff);
    expect(spr.a[6]).toBe(0xff);
    expect(spr.a[0]).toBe(0); // uncovered -> transparent
  });
});
