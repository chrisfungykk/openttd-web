/**
 * Sprite-atlas packing (V1a, spec 39 §2) — pure, three.js-free.
 */

import { describe, expect, it } from 'vitest';
import { packAtlas, blitRgba } from '../../src/render/atlas';

describe('packAtlas', () => {
  it('packs sprites left-to-right on one shelf when they fit', () => {
    const { rects, pages } = packAtlas([
      { key: 'a', w: 10, h: 20 },
      { key: 'b', w: 15, h: 8 },
    ], 64);
    expect(pages).toBe(1);
    expect(rects.get('a')).toEqual({ page: 0, x: 0, y: 0, w: 10, h: 20 });
    expect(rects.get('b')).toEqual({ page: 0, x: 10, y: 0, w: 15, h: 8 });
  });

  it('wraps to a new shelf when a row would overflow the page width', () => {
    const { rects } = packAtlas([
      { key: 'a', w: 40, h: 10 },
      { key: 'b', w: 40, h: 6 }, // doesn't fit next to a (40+40 > 64) — new shelf
    ], 64);
    expect(rects.get('a')).toEqual({ page: 0, x: 0, y: 0, w: 40, h: 10 });
    expect(rects.get('b')).toEqual({ page: 0, x: 0, y: 10, w: 40, h: 6 }); // below a's shelf (height 10)
  });

  it('opens a new page when a wrapped shelf would overflow the page height', () => {
    const { rects, pages } = packAtlas([
      { key: 'a', w: 64, h: 60 }, // fills the whole first shelf's width
      { key: 'b', w: 10, h: 60 }, // wraps to a new shelf (y=60); 60+60 > 64 → new page
    ], 64);
    expect(pages).toBe(2);
    expect(rects.get('a')!.page).toBe(0);
    expect(rects.get('b')).toEqual({ page: 1, x: 0, y: 0, w: 10, h: 60 });
  });

  it('is deterministic for a given input order', () => {
    const sprites = [{ key: 'x', w: 5, h: 5 }, { key: 'y', w: 5, h: 5 }, { key: 'z', w: 5, h: 5 }];
    const a = packAtlas(sprites, 32);
    const b = packAtlas(sprites, 32);
    expect([...a.rects.entries()]).toEqual([...b.rects.entries()]);
  });
});

describe('blitRgba', () => {
  it('copies a rect into the destination buffer, flipped vertically', () => {
    // 2×2 source: row0 = [R,R], row1 = [G,G] (top row R, bottom row G).
    const src = new Uint8Array([
      255, 0, 0, 255, 255, 0, 0, 255, // row 0 (top): red
      0, 255, 0, 255, 0, 255, 0, 255, // row 1 (bottom): green
    ]);
    const dst = new Uint8Array(4 * 4 * 4); // 4×4 page
    blitRgba(dst, 4, { x: 1, y: 1, w: 2, h: 2 }, src);
    // Flipped: dst row 1 (rect.y+0) should hold the SOURCE'S LAST row (green);
    // dst row 2 (rect.y+1) should hold the source's first row (red).
    const px = (x: number, y: number): number[] => {
      const o = (y * 4 + x) * 4;
      return [dst[o]!, dst[o + 1]!, dst[o + 2]!, dst[o + 3]!];
    };
    expect(px(1, 1)).toEqual([0, 255, 0, 255]); // green at the lowest rect row
    expect(px(2, 1)).toEqual([0, 255, 0, 255]);
    expect(px(1, 2)).toEqual([255, 0, 0, 255]); // red at the highest rect row
    expect(px(2, 2)).toEqual([255, 0, 0, 255]);
  });

  it('does not touch pixels outside the rect', () => {
    const src = new Uint8Array([1, 2, 3, 4]); // 1×1
    const dst = new Uint8Array(2 * 2 * 4);
    blitRgba(dst, 2, { x: 0, y: 0, w: 1, h: 1 }, src);
    expect([...dst.subarray(0, 4)]).toEqual([1, 2, 3, 4]);
    expect([...dst.subarray(4, 16)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
