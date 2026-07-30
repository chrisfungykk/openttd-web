/**
 * NewGRF sprite → RGBA — the pure pixel step of the billboard renderer. Maps the
 * decoded sprite (P14d) to a packed RGBA buffer using the DOS palette for 8bpp
 * indexed sprites. Three.js-free so it stays unit-testable.
 *
 * Upstream palette: ref/openttd @ 15.3, src/table/palettes.h:13-108 (see palette.ts).
 */

import type { DecodedSprite } from '../sim/newgrf_sprite';
import { DOS_PALETTE, remapPaletteIndex } from './palette';

/**
 * Pack a decoded sprite into RGBA bytes (width×height×4, row-major).
 * `indexed` sprites resolve `m` through the palette; otherwise the RGB channels are
 * used directly. Fully transparent pixels (`a === 0`, incl. magic blue) stay zeroed.
 * `companyColour` (V1a, spec 39 §1), when set, remaps indices in the 2CC
 * placeholder range through that company's gradient before the palette lookup.
 */
export function spriteToRgba(
  sprite: DecodedSprite,
  indexed: boolean,
  palette: Readonly<Uint8Array> = DOS_PALETTE,
  companyColour: number | null = null,
): Uint8Array {
  const n = sprite.width * sprite.height;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = sprite.a[i]!;
    if (a === 0) continue; // transparent
    const o = i * 4;
    if (indexed) {
      const p = remapPaletteIndex(sprite.m[i]!, companyColour) * 4;
      out[o] = palette[p]!;
      out[o + 1] = palette[p + 1]!;
      out[o + 2] = palette[p + 2]!;
    } else {
      out[o] = sprite.r[i]!;
      out[o + 1] = sprite.g[i]!;
      out[o + 2] = sprite.b[i]!;
    }
    out[o + 3] = a;
  }
  return out;
}
