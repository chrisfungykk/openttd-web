/**
 * D10 (spec 74) — container-v1 GRF sprites: the inline framing, the header
 * shape, and the compressed/uncompressed size split.
 *
 * Expected values are `LoadNextSprite` (spritecache.cpp:618-621) and
 * `LoadSpriteV1` (spriteloader/grf.cpp:222-246).
 */

import { describe, expect, it } from 'vitest';
import {
  readV1Sprites, v1SpriteHeader, detectContainerVersion, readRecords,
} from '../../src/sim/newgrf';
import { decodeSprite } from '../../src/sim/newgrf_sprite';
import { GrfAssets } from '../../src/render/grf_assets';

const u16 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];

/**
 * A v1 real sprite: `[u16 num][u8 type][u8 h][u16 w][i16 x][i16 y][data]`.
 *
 * `num - 8` is the **decompressed** size for an uncompressed sprite and the
 * **encoded** one for a compressed sprite (spec 74 §2), so the caller says
 * which; `decomp` defaults to the pixel count.
 */
const v1Sprite = (
  w: number, h: number, data: number[], type = 0x00, xoff = 0, yoff = 0,
  decomp = w * h,
): number[] => [
  ...u16((type & 0x02 ? data.length : decomp) + 8),
  type, h, ...u16(w), ...u16(xoff), ...u16(yoff), ...data,
];

/** A v1 pseudo-sprite: `[u16 num][0xFF][data]`. */
const v1Pseudo = (...data: number[]): number[] => [...u16(data.length), 0xff, ...data];

const END = [0, 0];

/** An uncompressed run of `n` literal bytes, as the RLE scheme encodes it. */
const literals = (bytes: number[]): number[] => [bytes.length, ...bytes];

describe('D10 container detection', () => {
  it('reports 1 for a headerless file', () => {
    expect(detectContainerVersion(new Uint8Array([...v1Sprite(2, 2, literals([1, 2, 3, 4])), ...END])))
      .toBe(1);
  });

  it('still reports 2 for a signed v2 file', () => {
    const v2 = new Uint8Array([0x00, 0x00, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0]);
    expect(detectContainerVersion(v2)).toBe(2);
  });
});

describe('D10 readV1Sprites (spec 74 §1-§2)', () => {
  it('reads an inline sprite with its header', () => {
    const buf = new Uint8Array([...v1Sprite(4, 3, literals([1, 2, 3]), 0x00, 5, -7, 3), ...END]);
    const s = readV1Sprites(buf);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ index: 0, width: 4, height: 3, xoff: 5, yoff: -7 });
  });

  it('reads height as one byte and width as two', () => {
    // The reverse of what a symmetric reader would guess (grf.cpp:233-235).
    const buf = new Uint8Array([...v1Sprite(300, 200, literals([1]), 0x00, 0, 0, 1), ...END]);
    expect(readV1Sprites(buf)[0]).toMatchObject({ width: 300, height: 200 });
  });

  it('sign-extends the offsets', () => {
    const buf = new Uint8Array([...v1Sprite(2, 2, literals([1]), 0x00, -3, -9, 1), ...END]);
    expect(readV1Sprites(buf)[0]).toMatchObject({ xoff: -3, yoff: -9 });
  });

  it('takes num - 8 as the *decompressed* size of an uncompressed sprite', () => {
    const buf = new Uint8Array([...v1Sprite(2, 2, literals([1, 2, 3, 4]), 0x00), ...END]);
    expect(readV1Sprites(buf)[0]!.decompSize).toBe(4);
  });

  it('finds an uncompressed sprite extent by walking the stream', () => {
    // `num - 8` is the decompressed size there, so the encoded length — which
    // includes each run's count byte — can only be found by decoding
    // (`SkipSpriteData`, spritecache.cpp:104-123).
    const data = literals([1, 2, 3, 4]);
    const buf = new Uint8Array([...v1Sprite(2, 2, data, 0x00), ...END]);
    const s = readV1Sprites(buf)[0]!;
    expect(s.end - s.start).toBe(data.length); // 5 bytes for 4 pixels
    expect(s.end - s.start).toBeGreaterThan(s.decompSize);
  });

  it('takes width x height as the size of a compressed sprite', () => {
    // Bit 0x02 means `num` is the *encoded* length, not the decompressed one.
    const buf = new Uint8Array([...v1Sprite(4, 5, literals([1, 2]), 0x02), ...END]);
    expect(readV1Sprites(buf)[0]!.decompSize).toBe(20);
    // …and `num - 8` is then the encoded length instead.
    const s = readV1Sprites(buf)[0]!;
    expect(s.end - s.start).toBe(3);
  });

  it('numbers sprites in file order, skipping pseudo-sprites', () => {
    const buf = new Uint8Array([
      ...v1Pseudo(0x08, 8, 1, 2, 3, 4),
      ...v1Sprite(2, 2, literals([1, 2, 3, 4])),
      ...v1Pseudo(0x01, 0x00, 1, 4),
      ...v1Sprite(2, 2, literals([5, 6, 7, 8])),
      ...END,
    ]);
    const s = readV1Sprites(buf);
    expect(s.map((x) => x.index)).toEqual([0, 1]);
  });

  it('agrees with the record walk on how many real sprites there are', () => {
    // The record walk is the alignment authority (spec 62 §4); this must match.
    const buf = new Uint8Array([
      ...v1Pseudo(0x08, 8, 1, 2, 3, 4),
      ...v1Sprite(2, 2, literals([1, 2, 3, 4])),
      ...v1Sprite(2, 2, literals([5, 6, 7, 8])),
      ...END,
    ]);
    const reals = readRecords(buf).records.filter((r) => r.isRealSprite).length;
    expect(readV1Sprites(buf)).toHaveLength(reals);
  });

  it('returns nothing for a v2 file', () => {
    const v2 = new Uint8Array([0x00, 0x00, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0]);
    expect(readV1Sprites(v2)).toEqual([]);
  });

  it('stops cleanly at a truncated sprite', () => {
    const buf = new Uint8Array([...u16(20), 0x00, 4, ...u16(4)]);
    expect(() => readV1Sprites(buf)).not.toThrow();
  });

  it('skips nothing for a zero-length uncompressed sprite', () => {
    // `SkipSpriteData` is passed `num - 8` unconditionally (spritecache.cpp
    // :652) and its loop is `while (num > 0)`, so a zero payload consumes no
    // encoded bytes. Substituting width × height there would eat the next
    // record's bytes and desynchronise the walk from that point on.
    const buf = new Uint8Array([
      ...v1Sprite(2, 2, [], 0x00, 0, 0, 0),
      ...v1Sprite(2, 2, literals([5, 6, 7, 8])),
      ...END,
    ]);
    const s = readV1Sprites(buf);
    expect(s).toHaveLength(2);
    expect(s[0]!.end - s[0]!.start).toBe(0);
    expect(readRecords(buf).records.filter((r) => r.isRealSprite)).toHaveLength(2);
  });

  it('rejects a back-reference that overruns the decompressed size', () => {
    // Upstream's `num` is unsigned, so an over-long back-reference wraps and it
    // reads to EOF — a failure. Ours must fail too rather than quietly
    // returning a short extent.
    // code < 0 → copies -(code >> 3) bytes; 0x80 as int8 is -128 → 16 bytes,
    // which overruns a 4-pixel sprite.
    const buf = new Uint8Array([
      ...v1Sprite(2, 2, [0x80, 0x00], 0x00),
      ...END,
    ]);
    expect(readV1Sprites(buf)).toHaveLength(0);
  });

  it('stops at the terminating zero size', () => {
    const buf = new Uint8Array([
      ...v1Sprite(2, 2, literals([1, 2, 3, 4])),
      ...END,
    ]);
    // A second sprite after the terminator is unreachable.
    expect(readV1Sprites(new Uint8Array([...buf, ...v1Sprite(2, 2, literals([9, 9, 9, 9]))])))
      .toHaveLength(1);
  });
});

describe('D10 v1SpriteHeader', () => {
  it('is always 8bpp palette — v1 has no colour-format byte', () => {
    const buf = new Uint8Array([...v1Sprite(2, 2, literals([1, 2, 3, 4])), ...END]);
    const h = v1SpriteHeader(readV1Sprites(buf)[0]!);
    expect(h.colourFmt).toBe(0x04);
    expect(h.containerVersion).toBe(1);
  });

  it('carries the sprite size the reader worked out', () => {
    const buf = new Uint8Array([...v1Sprite(3, 3, literals([1]), 0x02), ...END]);
    expect(v1SpriteHeader(readV1Sprites(buf)[0]!).decompSize).toBe(9);
  });
});

describe('D10 decoding a v1 sprite', () => {
  it('decodes an uncompressed run to its pixels', () => {
    const px = [10, 20, 30, 40];
    const buf = new Uint8Array([...v1Sprite(2, 2, literals(px)), ...END]);
    const s = readV1Sprites(buf)[0]!;
    const spr = decodeSprite(v1SpriteHeader(s), buf.subarray(s.start, s.end));
    expect([spr.width, spr.height]).toEqual([2, 2]);
    expect([...spr.m]).toEqual(px);
  });
});

describe('D10 GrfAssets in v1 mode (spec 74 §4)', () => {
  const file = (): Uint8Array => new Uint8Array([
    ...v1Pseudo(0x08, 8, 0x41, 0x42, 0x43, 0x44),
    ...v1Sprite(2, 2, literals([11, 12, 13, 14])),
    ...v1Sprite(2, 2, literals([21, 22, 23, 24]), 0x00, 4, -2),
    ...END,
  ]);

  it('constructs from a v1 file rather than throwing', () => {
    // Before D10 the loader refused anything that was not container v2.
    expect(() => new GrfAssets(file())).not.toThrow();
  });

  it('reports itself as v1', () => {
    expect(new GrfAssets(file()).isV1).toBe(true);
  });

  it('serves its sprites by file-order index', () => {
    const a = new GrfAssets(file());
    expect([...a.getSpriteByIndex(0)!.m]).toEqual([11, 12, 13, 14]);
    expect([...a.getSpriteByIndex(1)!.m]).toEqual([21, 22, 23, 24]);
  });

  it('returns null past the end', () => {
    expect(new GrfAssets(file()).getSpriteByIndex(9)).toBeNull();
  });

  it('reports every v1 sprite as indexed — the format is 8bpp only', () => {
    const a = new GrfAssets(file());
    expect(a.isIndexedByIndex(0)).toBe(true);
    expect(a.isIndexedByIndex(9)).toBe(false);
  });

  it('serves the sprite offsets a composited layer needs', () => {
    expect(new GrfAssets(file()).v1Offset(1)).toEqual({ x: 4, y: -2 });
  });

  it('caches a decode', () => {
    const a = new GrfAssets(file());
    expect(a.getSpriteByIndex(0)).toBe(a.getSpriteByIndex(0));
  });
});
