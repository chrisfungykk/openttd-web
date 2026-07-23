/**
 * G3b — climate-aware terrain bands (snow-line + desert). The pure height→colour
 * banding is unit-tested independent of the three.js mesh build.
 */

import { describe, expect, it } from 'vitest';
import { climateBands, landBand } from '../../src/render/terrain';

describe('G3b terrain climate bands', () => {
  it('arctic lowers the snow line vs temperate', () => {
    expect(climateBands('arctic').snowLine).toBeLessThan(climateBands('temperate').snowLine);
  });

  it('arctic caps mid heights with snow where temperate is still rock', () => {
    const h = 7;
    const arctic = landBand(h, climateBands('arctic'));   // ≥6 → snow
    const temperate = landBand(h, climateBands('temperate')); // <12 → rocky
    expect(arctic).toEqual([0.88, 0.9, 0.92]); // snow (bright)
    expect(temperate[0]).toBeLessThan(0.88);   // not snow
  });

  it('tropic paints sandy desert lowlands (no green grass)', () => {
    const cfg = climateBands('tropic');
    expect(cfg.desert).toBe(true);
    const [r, g, b] = landBand(2, cfg);
    expect(r).toBeGreaterThan(g); // sand: red > green
    expect(g).toBeGreaterThan(b);
  });

  it('temperate lowland stays green', () => {
    const [r, g, b] = landBand(2, climateBands('temperate'));
    expect(g).toBeGreaterThan(r); // grass: green-dominant
    expect(g).toBeGreaterThan(b);
  });
});
