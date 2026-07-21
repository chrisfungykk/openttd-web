/**
 * Camera snap-rotation math (C1). Pure `nearestSnapAzimuth` — the 90° step logic
 * that drives Q/E and the toolbar rotate buttons. No DOM / three instantiation.
 */

import { describe, expect, it } from 'vitest';
import { nearestSnapAzimuth } from '../../src/render/camera';

const ISO = Math.PI / 4;
const STEP = Math.PI / 2;

describe('nearestSnapAzimuth', () => {
  it('steps a full 90° from an exact iso reading', () => {
    expect(nearestSnapAzimuth(ISO, 1)).toBeCloseTo(ISO + STEP, 9);
    expect(nearestSnapAzimuth(ISO, -1)).toBeCloseTo(ISO - STEP, 9);
  });

  it('steps a full 90° from any exact grid reading (no half-step stall)', () => {
    for (let k = -3; k <= 3; k++) {
      const a = ISO + k * STEP;
      expect(nearestSnapAzimuth(a, 1)).toBeCloseTo(ISO + (k + 1) * STEP, 9);
      expect(nearestSnapAzimuth(a, -1)).toBeCloseTo(ISO + (k - 1) * STEP, 9);
    }
  });

  it('snaps a mid-drag angle to the next grid point in the drag direction', () => {
    for (const frac of [0.3, 0.5, 0.7]) {
      const mid = ISO + frac * STEP;
      expect(nearestSnapAzimuth(mid, 1)).toBeCloseTo(ISO + STEP, 9); // forward → up
      expect(nearestSnapAzimuth(mid, -1)).toBeCloseTo(ISO, 9); // back → down
    }
  });

  it('always lands on the iso 90° grid (an integer multiple of 90° from ISO)', () => {
    for (let i = -10; i <= 10; i++) {
      const a = nearestSnapAzimuth(ISO + i * 0.37, 1);
      const rel = (a - ISO) / STEP;
      expect(Math.abs(rel - Math.round(rel))).toBeLessThan(1e-9);
    }
  });

  it('is stable across the 2π wrap: large azimuths still step exactly one grid', () => {
    const big = ISO + 8 * STEP + 0.1; // many turns out plus a fraction
    const up = nearestSnapAzimuth(big, 1);
    const down = nearestSnapAzimuth(big, -1);
    expect((up - ISO) / STEP).toBeCloseTo(9, 9);
    expect((down - ISO) / STEP).toBeCloseTo(8, 9);
    expect(up - down).toBeCloseTo(STEP, 9);
  });
});
