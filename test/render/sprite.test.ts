/**
 * NewGRF sprite render pipeline (palette + RGBA pack). The three.js billboard on top
 * is browser-tier. Palette: table/palettes.h:13-108.
 */

import { describe, expect, it } from 'vitest';
import { DOS_PALETTE } from '../../src/render/palette';
import { spriteToRgba } from '../../src/render/sprite';
import { SpriteComponent, decodeSprite, type DecodedSprite } from '../../src/sim/newgrf_sprite';

function sprite(width: number, height: number, ch: Partial<DecodedSprite>): DecodedSprite {
  const n = width * height;
  const z = (): Uint8Array => new Uint8Array(n);
  return { width, height, r: ch.r ?? z(), g: ch.g ?? z(), b: ch.b ?? z(), a: ch.a ?? z(), m: ch.m ?? z() };
}

describe('DOS palette', () => {
  it('has 256 RGBA entries with the expected anchors', () => {
    expect(DOS_PALETTE.length).toBe(256 * 4);
    expect([...DOS_PALETTE.slice(0, 4)]).toEqual([0, 0, 0, 0]); // index 0 transparent
    expect([...DOS_PALETTE.slice(4, 8)]).toEqual([16, 16, 16, 255]); // index 1
    expect([...DOS_PALETTE.slice(1020, 1024)]).toEqual([252, 252, 252, 255]); // index 255 white
  });
});

describe('spriteToRgba', () => {
  it('maps indexed pixels through the palette', () => {
    const s = sprite(2, 1, { m: new Uint8Array([1, 5]), a: new Uint8Array([255, 255]) });
    expect([...spriteToRgba(s, true)]).toEqual([16, 16, 16, 255, 82, 80, 82, 255]);
  });

  it('keeps transparent pixels zeroed', () => {
    const s = sprite(2, 1, { m: new Uint8Array([3, 7]), a: new Uint8Array([0, 255]) });
    expect([...spriteToRgba(s, true)]).toEqual([0, 0, 0, 0, 115, 117, 115, 255]);
  });

  it('passes RGBA sprites through directly', () => {
    const s = sprite(1, 1, {
      r: new Uint8Array([10]),
      g: new Uint8Array([20]),
      b: new Uint8Array([30]),
      a: new Uint8Array([40]),
    });
    expect([...spriteToRgba(s, false)]).toEqual([10, 20, 30, 40]);
  });

  it('decodes an 8bpp sprite (P14d) and packs it to palette RGBA end-to-end', () => {
    const decoded = decodeSprite(
      { width: 2, height: 1, type: 0, colourFmt: SpriteComponent.Palette, containerVersion: 1 },
      new Uint8Array([2, 1, 5]), // literal run of palette indices 1, 5
    );
    expect([...spriteToRgba(decoded, true)]).toEqual([16, 16, 16, 255, 82, 80, 82, 255]);
  });
});
