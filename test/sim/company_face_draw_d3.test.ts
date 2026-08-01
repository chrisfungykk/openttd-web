/**
 * D3 (spec 67) — face composition: layer order, the sprite formula, the
 * palette indirection, and the active-variable gating.
 *
 * Expected values are upstream's `DrawCompanyManagerFace`
 * (company_gui.cpp:1120-1161) applied to the transcribed style tables
 * (`table/company_face.h`, ported S4).
 */

import { describe, expect, it } from 'vitest';
import {
  composeFace, faceSprite, facePalettes, faceSpriteIds, recolourToCompanyColour,
  SPR_GRADIENT, PALETTE_RECOLOUR_START,
  PALETTE_TO_BROWN, PALETTE_TO_BLUE, PALETTE_TO_GREEN,
} from '../../src/sim/company_face_draw';
import { faceVarsFor, FACE_STYLES } from '../../src/sim/data/company_faces';
import { activeFaceVars, setFaceBits, scaleFaceBits } from '../../src/sim/companies';

describe('D3 sprite constants', () => {
  it('has the gradient at 874 (sprites.h:336)', () => {
    expect(SPR_GRADIENT).toBe(874);
  });

  it('resolves the three eye colours to company-colour recolours', () => {
    // GetColourPalette(colour) = PALETTE_RECOLOUR_START + colour (sprite.h:188).
    expect(PALETTE_RECOLOUR_START).toBe(775);
    expect(recolourToCompanyColour(PALETTE_TO_BROWN)).toBe(13); // COLOUR_BROWN
    expect(recolourToCompanyColour(PALETTE_TO_BLUE)).toBe(8); // COLOUR_BLUE
    expect(recolourToCompanyColour(PALETTE_TO_GREEN)).toBe(6); // COLOUR_GREEN
  });

  it('rejects an id outside the sixteen company recolours', () => {
    expect(recolourToCompanyColour(774)).toBeNull();
    expect(recolourToCompanyColour(791)).toBeNull();
    expect(recolourToCompanyColour(SPR_GRADIENT)).toBeNull();
  });
});

describe('D3 GetSprite (company_manager_face.h:104-108)', () => {
  it('is the base sprite plus the variable value', () => {
    const chin = faceVarsFor(0).find((v) => v.name === 'Chin')!;
    expect(faceSprite(0, chin)).toBe(chin.data);
    // Chin is offset 7, length 2 → value 2 selects base + 2.
    expect(faceSprite(setFaceBits(0, chin, 2), chin)).toBe(chin.data + 2);
  });

  it('always draws the base sprite for a zero-length variable', () => {
    const fixed = faceVarsFor(0).find((v) => v.length === 0)!;
    expect(faceSprite(0xffffffff, fixed)).toBe(fixed.data);
  });
});

describe('D3 layer order is table order (company_gui.cpp:1153-1159)', () => {
  it('emits active sprite layers in the style table order', () => {
    const vars = faceVarsFor(0);
    const face = composeFace(0, 0);
    const active = activeFaceVars(0, vars);
    const spriteIndices = vars
      .map((v, i) => (v.type === 'sprite' && (active & (1 << i)) !== 0 ? i : -1))
      .filter((i) => i >= 0);
    expect(face.layers.map((l) => l.varIndex)).toEqual(spriteIndices);
    // Ascending — the iteration is over set bits of the active mask, which are
    // variable indices in table order, so array order is z-order.
    expect(face.layers.map((l) => l.varIndex))
      .toEqual([...face.layers.map((l) => l.varIndex)].sort((a, b) => a - b));
  });

  it('draws the gradient first, and it is not a face layer', () => {
    const face = composeFace(0, 0);
    expect(face.gradient).toBe(SPR_GRADIENT);
    expect(face.layers.some((l) => l.sprite === SPR_GRADIENT)).toBe(false);
  });

  it('emits no layer for a palette variable — it recolours, it does not draw', () => {
    const vars = faceVarsFor(0);
    const paletteIdx = vars.findIndex((v) => v.type === 'palette');
    expect(paletteIdx).toBeGreaterThanOrEqual(0);
    expect(composeFace(0, 0).layers.some((l) => l.varIndex === paletteIdx)).toBe(false);
  });

  it('emits no layer for a toggle variable', () => {
    const vars = faceVarsFor(0);
    const toggleIdx = vars.findIndex((v) => v.type === 'toggle');
    expect(composeFace(0, 0).layers.some((l) => l.varIndex === toggleIdx)).toBe(false);
  });

  it('composes every style without throwing', () => {
    for (let style = 0; style < FACE_STYLES.length; style++) {
      expect(composeFace(style, 0).layers.length).toBeGreaterThan(0);
    }
  });
});

describe('D3 active variables gate the layers (GetActiveFaceVars)', () => {
  it('drops the moustache sprite when the moustache toggle hides it', () => {
    const vars = faceVarsFor(0);
    const toggle = vars.find((v) => v.type === 'toggle' && v.name === 'Moustache')!;
    const moustacheIdx = vars.findIndex((v) => v.type === 'sprite' && v.name === 'Moustache');
    expect(moustacheIdx).toBeGreaterThanOrEqual(0);

    const off = setFaceBits(0, toggle, 0);
    const on = setFaceBits(0, toggle, 1);
    const offHas = composeFace(0, off).layers.some((l) => l.varIndex === moustacheIdx);
    const onHas = composeFace(0, on).layers.some((l) => l.varIndex === moustacheIdx);
    // Exactly one state carries the moustache style — which one depends on the
    // table's toggleOff/toggleOn masks, and that is the point of the test.
    expect(offHas).not.toBe(onHas);
  });

  it('never emits a layer for an inactive variable', () => {
    for (let style = 0; style < FACE_STYLES.length; style++) {
      const vars = faceVarsFor(style);
      for (const bits of [0, 0x1234_5678, 0xffff_ffff]) {
        const active = activeFaceVars(bits, vars);
        for (const layer of composeFace(style, bits).layers) {
          expect((active & (1 << layer.varIndex)) !== 0).toBe(true);
        }
      }
    }
  });
});

describe('D3 palette indirection (company_gui.cpp:1132-1147)', () => {
  it('maps a palette variable onto the variables its mask names', () => {
    const vars = faceVarsFor(0);
    const eye = vars.find((v) => v.type === 'palette')!;
    const pals = facePalettes(setFaceBits(0, eye, 1), vars);
    // Every affected index gets the same colour — the one the var's bits select.
    for (const [affected, pal] of pals) {
      expect((eye.data & (1 << affected)) !== 0).toBe(true);
      expect(pal).toBe(PALETTE_TO_BLUE);
    }
    expect(pals.size).toBeGreaterThan(0);
  });

  it('selects brown / blue / green by the variable value', () => {
    const vars = faceVarsFor(0);
    const eye = vars.find((v) => v.type === 'palette')!;
    const at = (val: number): number => [...facePalettes(setFaceBits(0, eye, val), vars).values()][0]!;
    expect(at(0)).toBe(PALETTE_TO_BROWN);
    expect(at(1)).toBe(PALETTE_TO_BLUE);
    expect(at(2)).toBe(PALETTE_TO_GREEN);
  });

  it('clamps an out-of-range value rather than throwing', () => {
    // Upstream's `default: NOT_REACHED()` is unreachable for a *valid* face,
    // but a face out of a save can be anything.
    const vars = faceVarsFor(0);
    const eye = vars.find((v) => v.type === 'palette')!;
    expect([...facePalettes(setFaceBits(0, eye, 3), vars).values()][0]).toBe(PALETTE_TO_BROWN);
  });

  it('carries the recolour onto exactly the layers the mask names', () => {
    const vars = faceVarsFor(0);
    const eye = vars.find((v) => v.type === 'palette')!;
    const face = composeFace(0, setFaceBits(0, eye, 2));
    for (const layer of face.layers) {
      const expected = (eye.data & (1 << layer.varIndex)) !== 0 ? PALETTE_TO_GREEN : null;
      expect(layer.recolour).toBe(expected);
    }
  });
});

describe('D3 the layer list is a function of the face alone', () => {
  it('is stable for the same input', () => {
    expect(composeFace(1, 0x0badf00d)).toEqual(composeFace(1, 0x0badf00d));
  });

  it('changes when a sprite variable changes', () => {
    const vars = faceVarsFor(0);
    const nose = vars.find((v) => v.type === 'sprite' && v.name === 'Nose')!;
    const a = composeFace(0, setFaceBits(0, nose, 0));
    const b = composeFace(0, setFaceBits(0, nose, 1));
    expect(a).not.toEqual(b);
  });

  it('composes a repaired face for out-of-range bits', () => {
    // Anything a save can hold must compose; scaleFaceBits is what repairs it.
    for (let style = 0; style < FACE_STYLES.length; style++) {
      const repaired = scaleFaceBits(0xffff_ffff, faceVarsFor(style));
      expect(composeFace(style, repaired).layers.length).toBeGreaterThan(0);
    }
  });
});

describe('D3 faceSpriteIds — the closed set for atlas packing', () => {
  it('includes the gradient', () => {
    expect(faceSpriteIds()).toContain(SPR_GRADIENT);
  });

  it('covers every sprite any valid face of any style can reach', () => {
    const ids = new Set(faceSpriteIds());
    for (let style = 0; style < FACE_STYLES.length; style++) {
      const vars = faceVarsFor(style);
      for (let i = 0; i < vars.length; i++) {
        const v = vars[i]!;
        if (v.type !== 'sprite') continue;
        for (let val = 0; val < v.validValues; val++) {
          expect(ids.has(v.data + val)).toBe(true);
        }
      }
    }
  });

  it('is sorted and free of duplicates', () => {
    const ids = faceSpriteIds();
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
  });
});
