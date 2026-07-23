/**
 * V6c — ship lock z-transit height (pure, no three.js). A lock lifts a ship one
 * height step: lower end 0, upper end stepH, the middle tile ramps between them
 * by fractional progress.
 */

import { describe, expect, it } from 'vitest';
import { lockTransitY } from '../../src/render/watercraft';
import { LockPart } from '../../src/sim/water';

const STEP = 0.5;

describe('V6c lock transit height', () => {
  it('sits at the lower level, the upper level, and ramps across the middle', () => {
    expect(lockTransitY(LockPart.Lower, 0.5, STEP)).toBe(0);
    expect(lockTransitY(LockPart.Upper, 0.5, STEP)).toBe(STEP);
    expect(lockTransitY(LockPart.Middle, 0, STEP)).toBe(0);
    expect(lockTransitY(LockPart.Middle, 1, STEP)).toBe(STEP);
    expect(lockTransitY(LockPart.Middle, 0.5, STEP)).toBeCloseTo(STEP / 2, 6);
  });

  it('ramps monotonically and clamps out-of-range progress', () => {
    const a = lockTransitY(LockPart.Middle, 0.25, STEP);
    const b = lockTransitY(LockPart.Middle, 0.75, STEP);
    expect(b).toBeGreaterThan(a);
    expect(lockTransitY(LockPart.Middle, -1, STEP)).toBe(0); // clamp low
    expect(lockTransitY(LockPart.Middle, 2, STEP)).toBe(STEP); // clamp high
  });
});
