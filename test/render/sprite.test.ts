/**
 * NewGRF sprite render pipeline (palette + RGBA pack). The three.js billboard on top
 * is browser-tier. Palette: table/palettes.h:13-108.
 */

import { describe, expect, it } from 'vitest';
import { COLOUR_GRADIENT, DOS_PALETTE, PALETTE_CC_RANGE, PALETTE_CC_START, remapPaletteIndex } from '../../src/render/palette';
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

  it('remaps 2CC placeholder pixels through the given company colour (V1a)', () => {
    // Palette index 198 is shade 0 of the CC range; DARK_BLUE (0) is the
    // identity gradient, so this should be unaffected by the remap...
    const identity = sprite(1, 1, { m: new Uint8Array([198]), a: new Uint8Array([255]) });
    expect([...spriteToRgba(identity, true, DOS_PALETTE, 0)]).toEqual([...DOS_PALETTE.slice(198 * 4, 198 * 4 + 4)]);
    // ...while GREY (14)'s shade 0 remaps to raw index 4, a different RGB.
    const grey = sprite(1, 1, { m: new Uint8Array([198]), a: new Uint8Array([255]) });
    expect([...spriteToRgba(grey, true, DOS_PALETTE, 14)]).toEqual([...DOS_PALETTE.slice(4 * 4, 4 * 4 + 4)]);
  });

  it('leaves indices outside the 2CC range untouched regardless of companyColour', () => {
    const s = sprite(1, 1, { m: new Uint8Array([1]), a: new Uint8Array([255]) });
    expect([...spriteToRgba(s, true, DOS_PALETTE, 5)]).toEqual([16, 16, 16, 255]);
  });
});

describe('remapPaletteIndex (2CC, spec 39 §1)', () => {
  it('passes every index through unchanged when companyColour is null', () => {
    for (const i of [0, 1, 198, 205, 255]) expect(remapPaletteIndex(i, null)).toBe(i);
  });

  it('passes non-CC-range indices through unchanged for any company colour', () => {
    expect(remapPaletteIndex(197, 3)).toBe(197);
    expect(remapPaletteIndex(206, 3)).toBe(206);
  });

  it('remaps every shade of every Colours value to its cited gradient index', () => {
    for (let colour = 0; colour < 16; colour++) {
      for (let shade = 0; shade < PALETTE_CC_RANGE; shade++) {
        expect(remapPaletteIndex(PALETTE_CC_START + shade, colour)).toBe(COLOUR_GRADIENT[colour]![shade]);
      }
    }
  });

  it('matches the investigator-sourced anchors (DARK_BLUE identity, GREY→4..11)', () => {
    expect(remapPaletteIndex(198, 0)).toBe(198); // DARK_BLUE shade 0
    expect(remapPaletteIndex(205, 0)).toBe(205); // DARK_BLUE shade 7
    expect(remapPaletteIndex(198, 14)).toBe(4);  // GREY shade 0
    expect(remapPaletteIndex(205, 14)).toBe(11); // GREY shade 7
  });
});
