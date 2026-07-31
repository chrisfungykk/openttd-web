/**
 * V5 (spec 46 §3): the invisibility-strip column hit-test — the pure part of the
 * transparency toolbar's click routing (transparency_gui.cpp:87-96 scans the
 * button x-ranges to find which column a strip click fell under).
 */
import { describe, it, expect } from 'vitest';
import { columnAt } from '../../src/ui/pix/toolbar_transparency';
import { TRANSPARENCY_OPTIONS } from '../../src/render/transparency';

const W = 30;
const SPACE = 1;

describe('columnAt', () => {
  it('resolves each button column from its left edge', () => {
    TRANSPARENCY_OPTIONS.forEach((_, i) => {
      expect(columnAt(i * (W + SPACE), W, SPACE)).toBe(i);
      expect(columnAt(i * (W + SPACE) + W - 1, W, SPACE)).toBe(i); // right edge, inclusive
    });
  });

  it('the inter-button gap belongs to no column', () => {
    // Button 0 spans [0,30); the 1px gap at x=30 is dead space.
    expect(columnAt(W, W, SPACE)).toBeNull();
    expect(columnAt(W + SPACE, W, SPACE)).toBe(1);
  });

  it('past the last button and before the first yield null', () => {
    const n = TRANSPARENCY_OPTIONS.length;
    expect(columnAt(n * (W + SPACE), W, SPACE)).toBeNull();
    expect(columnAt(-1, W, SPACE)).toBeNull();
  });

  it('covers exactly the 9 option columns', () => {
    const cols = new Set<number>();
    for (let x = 0; x < TRANSPARENCY_OPTIONS.length * (W + SPACE); x++) {
      const c = columnAt(x, W, SPACE);
      if (c !== null) cols.add(c);
    }
    expect([...cols].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
