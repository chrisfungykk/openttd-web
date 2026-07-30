/**
 * V1b regression: container-v2 chunked sprite framing.
 *
 * `grf_assets.ts` used to treat every sprite's compressed stream as starting
 * right after the 10-byte mini-header and derive `decompSize` as `size - 10`.
 * That is only right for *plain* sprites. Chunked ones (type bit 0x08) store
 * their decompressed length as a u32 in the file after the offsets, and the
 * compressed data starts 4 bytes later — upstream
 * `src/spriteloader/grf.cpp:338-340`:
 *
 *   "For chunked encoding we store the decompressed size in the file,
 *    otherwise we can calculate it from the image dimensions."
 *
 * Getting it wrong made every chunked sprite decode to null. Since OpenGFX
 * stores all the rail/road/station ground art chunked, V1a's retro tier silently
 * found only plain sprites (trees, houses) and V1b's whole infrastructure layer
 * came back empty. These tests build a two-sprite container-v2 GRF by hand — one
 * plain, one chunked — and assert both decode.
 */

import { describe, expect, it } from 'vitest';
import { GrfAssets, SPRITE_ID_OFFSET } from '../../src/render/grf_assets';

const V2_SIG = [0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a];

function u16(v: number): number[] { return [v & 0xff, (v >> 8) & 0xff]; }
function u32(v: number): number[] { return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]; }

/**
 * A minimal container-v2 GRF: header, an empty info section, then the given
 * data-section entries. Each entry is
 * `[u32 id][u32 size][info][zoom][u16 h][u16 w][i16 x][i16 y]<payload>`
 * where `size` counts everything from the `info` byte onward.
 */
function buildGrf(entries: { id: number; info: number; w: number; h: number; payload: number[] }[]): Uint8Array {
  const bytes: number[] = [0, 0, ...V2_SIG, ...u32(0), 0];
  bytes.push(...u32(0)); // info section: immediate terminator
  for (const e of entries) {
    const mini = [e.info, 0, ...u16(e.h), ...u16(e.w), ...u16(0), ...u16(0)];
    bytes.push(...u32(e.id), ...u32(mini.length + e.payload.length), ...mini, ...e.payload);
  }
  bytes.push(...u32(0)); // data section terminator
  return new Uint8Array(bytes);
}

/** Uncompressed LZ77 block: a literal run of `data.length` bytes. */
function literalRun(data: number[]): number[] {
  return [data.length & 0x7f, ...data];
}

describe('container-v2 sprite framing', () => {
  it('decodes a plain 8bpp palette sprite (decompSize from w×h×bpp)', () => {
    // 2×1 palette sprite, indices 5 and 9.
    const assets = new GrfAssets(buildGrf([
      { id: 100, info: 0x04, w: 2, h: 1, payload: literalRun([5, 9]) },
    ]));
    const spr = assets.getSprite(100 - SPRITE_ID_OFFSET);
    expect(spr).not.toBeNull();
    expect([spr!.width, spr!.height]).toEqual([2, 1]);
    expect([...spr!.m.slice(0, 2)]).toEqual([5, 9]);
  });

  it('decodes a chunked sprite, reading decompSize from the file', () => {
    // One 2×1 palette row, chunk-encoded. Decompressed layout:
    //   [u16 row-0 offset = 2][chunk header: length|0x80, skip][pixels]
    const decomp = [...u16(2), 0x80 | 2, 0, 7, 8];
    const assets = new GrfAssets(buildGrf([
      {
        id: 200,
        info: 0x04 | 0x08, // palette + chunked
        w: 2,
        h: 1,
        payload: [...u32(decomp.length), ...literalRun(decomp)],
      },
    ]));
    const spr = assets.getSprite(200 - SPRITE_ID_OFFSET);
    expect(spr).not.toBeNull();
    expect([spr!.width, spr!.height]).toEqual([2, 1]);
    expect([...spr!.m.slice(0, 2)]).toEqual([7, 8]);
  });

  // NOTE: the mirror-image negative test (feed a chunked entry *without* its
  // decompSize field, as the pre-fix loader assumed) is deliberately omitted. It
  // passes, but it makes the decoder read a garbage 4-byte length (~8.5 MB here)
  // and grind for a minute allocating and walking that buffer — a malformed-input
  // robustness gap worth its own bounds check when P1 lets users load arbitrary
  // `.grf` files, not something to pay 60s per test run for now.

  it('both plain and chunked sprites in one file decode independently', () => {
    const decomp = [...u16(2), 0x80 | 2, 0, 1, 2];
    const assets = new GrfAssets(buildGrf([
      { id: 10, info: 0x04, w: 2, h: 1, payload: literalRun([3, 4]) },
      { id: 11, info: 0x04 | 0x08, w: 2, h: 1, payload: [...u32(decomp.length), ...literalRun(decomp)] },
    ]));
    expect([...assets.getSprite(10 - SPRITE_ID_OFFSET)!.m.slice(0, 2)]).toEqual([3, 4]);
    expect([...assets.getSprite(11 - SPRITE_ID_OFFSET)!.m.slice(0, 2)]).toEqual([1, 2]);
    expect(assets.spriteCount).toBe(2);
  });
});

describe('data-section id vs upstream SpriteID', () => {
  it('getSprite takes an upstream SpriteID and adds SPRITE_ID_OFFSET', () => {
    // Id 0 terminates the data section, so OpenGFX's first real sprite is id 1
    // where upstream numbers that same sprite 0. Every lookup shifts by one.
    expect(SPRITE_ID_OFFSET).toBe(1);
    const assets = new GrfAssets(buildGrf([
      { id: 4062, info: 0x04, w: 2, h: 1, payload: literalRun([9, 9]) },
    ]));
    // Upstream SPR_FLAT_WATER_TILE is 4061; the art sits at data id 4062.
    expect(assets.getSprite(4061)).not.toBeNull();
    expect(assets.getSprite(4062)).toBeNull();
  });

  it('isIndexed applies the same offset as getSprite', () => {
    const assets = new GrfAssets(buildGrf([
      { id: 501, info: 0x04, w: 1, h: 1, payload: literalRun([7]) }, // palette-only
      { id: 601, info: 0x01, w: 1, h: 1, payload: literalRun([1, 2, 3]) }, // RGB
    ]));
    expect(assets.isIndexed(500)).toBe(true);
    expect(assets.isIndexed(600)).toBe(false);
    expect(assets.isIndexed(501)).toBe(false); // shifted — nothing at data id 502
  });
});
