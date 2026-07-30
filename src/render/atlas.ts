/**
 * Sprite-atlas packing (V1a, spec 39 §2) — the pure, three.js-free half of the
 * retro-renderer atlas pipeline. `packAtlas` lays out a set of decoded-sprite
 * bitmaps into fixed-size square pages (deterministic shelf/row packing, input
 * order = first-seen variant order); `blitRgba` copies one bitmap into a page's
 * backing buffer at its packed rect, flipping it vertically so the page's
 * `DataTexture` can stay at its default `flipY = false` (the flip must be baked
 * in per-sprite — a single whole-texture `flipY` would mirror the *page*, not
 * each independent sub-rect within it).
 */

export interface AtlasRect {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Deterministic shelf packing of same-order sprites into `pageSize`² pages. */
export function packAtlas(
  sprites: { key: string; w: number; h: number }[],
  pageSize: number,
): { rects: Map<string, AtlasRect>; pages: number } {
  const rects = new Map<string, AtlasRect>();
  let page = 0;
  let x = 0;
  let y = 0;
  let shelfH = 0;
  for (const s of sprites) {
    if (x + s.w > pageSize) { // wrap to a new shelf
      x = 0;
      y += shelfH;
      shelfH = 0;
    }
    if (y + s.h > pageSize) { // shelf doesn't fit this page — open a new one
      page++;
      x = 0;
      y = 0;
      shelfH = 0;
    }
    rects.set(s.key, { page, x, y, w: s.w, h: s.h });
    x += s.w;
    shelfH = Math.max(shelfH, s.h);
  }
  return { rects, pages: page + 1 };
}

/**
 * Copy `srcRgba` (`rect.w`×`rect.h`×4, row-major, row 0 = image top) into `dst`
 * (`dstW`×dstH×4) at `rect`'s (x,y), flipping rows vertically so row 0 lands at
 * the *last* buffer row of the rect. Combined with a plain (non-flipped)
 * `DataTexture` and the standard `PlaneGeometry` UV convention (v=0 bottom,
 * v=1 top), this reproduces the same on-screen orientation the previous
 * per-sprite `DataTexture.flipY = true` billboards had.
 */
export function blitRgba(dst: Uint8Array, dstW: number, rect: { x: number; y: number; w: number; h: number }, srcRgba: Uint8Array): void {
  for (let row = 0; row < rect.h; row++) {
    const srcOff = row * rect.w * 4;
    const dstRow = rect.y + (rect.h - 1 - row);
    const dstOff = (dstRow * dstW + rect.x) * 4;
    dst.set(srcRgba.subarray(srcOff, srcOff + rect.w * 4), dstOff);
  }
}
