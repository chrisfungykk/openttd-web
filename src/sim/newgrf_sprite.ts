/**
 * NewGRF real sprite decode — P14d. Pure byte→pixel transform.
 *
 * Exact port. Spec: docs/spec/13-sprite-decode.md.
 * Upstream: ref/openttd @ 15.3
 *   src/spriteloader/grf.cpp:57-213 (DecodeSingleSprite)
 *   src/spriteloader/spriteloader.hpp:22-28,48-54 (SpriteComponent + CommonPixel)
 *
 * Real sprites are not zlib'd — compression is the custom LZ in pass 1. This
 * decoder takes an already-split sprite header + compressed stream (the container
 * v1/v2 file framing lives in the loader); output is SoA CommonPixel channels.
 */

/** Colour component bits of the sprite `type` byte (spriteloader.hpp:22-28). */
export enum SpriteComponent {
  RGB = 0x01,
  Alpha = 0x02,
  Palette = 0x04,
}

/** Chunked/tile-compressed (transparency scanline) flag in the type byte. */
export const SPRITE_CHUNKED = 0x08;

export interface SpriteHeader {
  width: number;
  height: number;
  /** Full type byte (bit 0x08 = chunked). */
  type: number;
  /** Colour components bitset (RGB/Alpha/Palette). */
  colourFmt: number;
  /** Container version (1 or 2): affects the row-offset table + wide chunk headers. */
  containerVersion: number;
  /** Decompressed size in bytes. Required for chunked; defaults to w*h*bpp otherwise. */
  decompSize?: number;
}

export interface DecodedSprite {
  width: number;
  height: number;
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
  a: Uint8Array;
  m: Uint8Array;
}

export class SpriteDecodeError extends Error {}

/** bpp from colour components (grf.cpp:104-107). */
export function spriteBpp(colourFmt: number): number {
  let bpp = 0;
  if (colourFmt & SpriteComponent.RGB) bpp += 3;
  if (colourFmt & SpriteComponent.Alpha) bpp += 1;
  if (colourFmt & SpriteComponent.Palette) bpp += 1;
  return bpp;
}

/** Pass 1 — LZ decompress the sprite stream into a `size`-byte buffer (grf.cpp:73-96). */
export function decompressSpriteStream(comp: Uint8Array, size: number): Uint8Array {
  const dest = new Uint8Array(size);
  let d = 0; // write cursor
  let s = 0; // read cursor
  let num = size;
  while (num > 0) {
    const code = (comp[s++]! << 24) >> 24; // signed int8
    if (code >= 0) {
      let run = code === 0 ? 0x80 : code;
      num -= run;
      if (num < 0) throw new SpriteDecodeError('literal run overflow');
      for (; run > 0; run--) dest[d++] = comp[s++]!;
    } else {
      const offset = ((code & 7) << 8) | comp[s++]!;
      if (d - offset < 0) throw new SpriteDecodeError('back-reference underflow');
      let run = -(code >> 3);
      num -= run;
      if (num < 0) throw new SpriteDecodeError('back-reference overflow');
      for (; run > 0; run--) {
        dest[d] = dest[d - offset]!;
        d++;
      }
    }
  }
  return dest;
}

/** Decode a real sprite (LZ pass + chunked/plain interpret) to SoA pixel channels. */
export function decodeSprite(header: SpriteHeader, comp: Uint8Array): DecodedSprite {
  const { width, height, type, colourFmt, containerVersion } = header;
  const bpp = spriteBpp(colourFmt);
  const size = header.decompSize ?? width * height * bpp;
  const dest = decompressSpriteStream(comp, size);

  const n = width * height;
  const out: DecodedSprite = {
    width,
    height,
    r: new Uint8Array(n),
    g: new Uint8Array(n),
    b: new Uint8Array(n),
    a: new Uint8Array(n),
    m: new Uint8Array(n),
  };

  const paletteOnly = colourFmt === SpriteComponent.Palette;
  const hasRGB = (colourFmt & SpriteComponent.RGB) !== 0;
  const hasAlpha = (colourFmt & SpriteComponent.Alpha) !== 0;
  const hasPalette = (colourFmt & SpriteComponent.Palette) !== 0;

  /** Read one pixel (bpp bytes) from `src` into output index `pi`; return new src. */
  const readPixel = (pi: number, src: number): number => {
    if (hasRGB) {
      out.r[pi] = dest[src++]!;
      out.g[pi] = dest[src++]!;
      out.b[pi] = dest[src++]!;
    }
    out.a[pi] = hasAlpha ? dest[src++]! : 0xff;
    if (hasPalette) {
      const idx = dest[src++]!;
      out.m[pi] = idx;
      if (paletteOnly && idx === 0) out.a[pi] = 0x00; // magic blue
    }
    return src;
  };

  if (type & SPRITE_CHUNKED) {
    const wide = containerVersion >= 2 && width > 256;
    const table4 = containerVersion >= 2 && size > 0xffff;
    for (let y = 0; y < height; y++) {
      let p =
        (table4
          ? dest[y * 4]! | (dest[y * 4 + 1]! << 8) | (dest[y * 4 + 2]! << 16) | (dest[y * 4 + 3]! << 24)
          : dest[y * 2]! | (dest[y * 2 + 1]! << 8)) >>> 0;
      let last = false;
      do {
        let length: number;
        let skip: number;
        if (wide) {
          if (p + 4 > size) throw new SpriteDecodeError('chunk header out of range');
          last = (dest[p + 1]! & 0x80) !== 0;
          length = ((dest[p + 1]! & 0x7f) << 8) | dest[p]!;
          skip = (dest[p + 3]! << 8) | dest[p + 2]!;
          p += 4;
        } else {
          if (p + 2 > size) throw new SpriteDecodeError('chunk header out of range');
          last = (dest[p]! & 0x80) !== 0;
          length = dest[p]! & 0x7f;
          skip = dest[p + 1]!;
          p += 2;
        }
        if (skip + length > width || p + length * bpp > size) {
          throw new SpriteDecodeError('chunk data out of range');
        }
        let pi = y * width + skip;
        for (let x = 0; x < length; x++) {
          p = readPixel(pi, p);
          pi++;
        }
      } while (!last);
    }
  } else {
    if (size < n * bpp) throw new SpriteDecodeError('plain sprite too small');
    let src = 0;
    for (let i = 0; i < n; i++) src = readPixel(i, src);
  }

  return out;
}
