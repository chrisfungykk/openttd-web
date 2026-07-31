/**
 * U1 oracles — window auto-placement + caption clamping (spec 47 §2, §3.1).
 * Ports of window.cpp IsGoodAutoPlace1/2 (:1542/:1578), GetAutoPlacePosition
 * (:1617) and EnsureVisibleCaption (:2062). Pure geometry, no DOM.
 */
import { describe, it, expect } from 'vitest';
import {
  autoPlace, clampCaption, isGoodAutoPlace1, isGoodAutoPlace2, CASCADE_STEP,
  type Rect, type Screen,
} from '../../../src/ui/pix/placement';

const scr: Screen = { width: 800, height: 600, toolbarY: 40, statusY: 566 };

describe('isGoodAutoPlace1 (window.cpp:1542-1564)', () => {
  it('accepts a free rect fully inside the usable screen', () => {
    expect(isGoodAutoPlace1(0, 40, 100, 100, scr, [])).toBe(true);
  });

  it('rejects a rect above the toolbar', () => {
    expect(isGoodAutoPlace1(0, 39, 100, 100, scr, [])).toBe(false);
  });

  it('rejects a rect running off the right or bottom edge', () => {
    expect(isGoodAutoPlace1(750, 40, 100, 100, scr, [])).toBe(false);
    expect(isGoodAutoPlace1(0, 550, 100, 100, scr, [])).toBe(false);
  });

  it('rejects any overlap with an existing window', () => {
    const existing: Rect[] = [{ x: 0, y: 40, w: 100, h: 100 }];
    expect(isGoodAutoPlace1(99, 40, 100, 100, scr, existing)).toBe(false);
    // Edge-touching is not overlap (half-open test).
    expect(isGoodAutoPlace1(100, 40, 100, 100, scr, existing)).toBe(true);
  });
});

describe('isGoodAutoPlace2 (window.cpp:1578-1606)', () => {
  it('allows the left edge to hang up to width/4 off-screen', () => {
    expect(isGoodAutoPlace2(-25, 40, 100, 100, scr, [])).toBe(true);
    expect(isGoodAutoPlace2(-26, 40, 100, 100, scr, [])).toBe(false);
  });

  it('allows starting at most width/2 short of the right edge', () => {
    expect(isGoodAutoPlace2(750, 40, 100, 100, scr, [])).toBe(true);
    expect(isGoodAutoPlace2(751, 40, 100, 100, scr, [])).toBe(false);
  });

  it('requires height/4 to stay above the bottom', () => {
    expect(isGoodAutoPlace2(0, 575, 100, 100, scr, [])).toBe(true);
    expect(isGoodAutoPlace2(0, 576, 100, 100, scr, [])).toBe(false);
  });
});

describe('autoPlace (window.cpp:1617-1672)', () => {
  it('puts the first window at the top-left of the usable screen', () => {
    expect(autoPlace(200, 150, scr, [])).toEqual({ x: 0, y: 40 });
  });

  it('tiles the second window to the right of the first', () => {
    const first: Rect = { x: 0, y: 40, w: 200, h: 150 };
    expect(autoPlace(200, 150, scr, [first])).toEqual({ x: 200, y: 40 });
  });

  it('never returns a position overlapping an existing window while space allows', () => {
    const existing: Rect[] = [];
    for (let i = 0; i < 6; i++) {
      const p = autoPlace(180, 140, scr, existing);
      for (const e of existing) {
        const clear =
          p.x + 180 <= e.x || e.x + e.w <= p.x || p.y + 140 <= e.y || e.y + e.h <= p.y;
        expect(clear).toBe(true);
      }
      existing.push({ x: p.x, y: p.y, w: 180, h: 140 });
    }
  });

  it('falls back to a diagonal cascade when nothing fits, never stacking exactly', () => {
    // One window covering the whole usable area: every strict/lenient candidate
    // overlaps, so pass 4 runs and must step off the occupied corner.
    const full: Rect[] = [{ x: 0, y: 40, w: 800, h: 526 }];
    const p = autoPlace(300, 200, scr, full);
    expect(p).toEqual({ x: CASCADE_STEP.x, y: 40 + CASCADE_STEP.y });
  });
});

describe('clampCaption (EnsureVisibleCaption, window.cpp:2062-2087)', () => {
  const CAP = 16;

  it('keeps a caption sliver on screen when dragged far left or right', () => {
    expect(clampCaption(-500, 100, 200, CAP, scr).x).toBe(CAP - 200);
    expect(clampCaption(5000, 100, 200, CAP, scr).x).toBe(scr.width - CAP);
  });

  it('pushes the caption below the toolbar', () => {
    expect(clampCaption(10, 0, 200, CAP, scr).y).toBe(scr.toolbarY);
  });

  it('keeps the caption above the status bar', () => {
    expect(clampCaption(10, 590, 200, CAP, scr).y).toBe(scr.statusY - CAP);
  });

  it('leaves an in-bounds position untouched', () => {
    expect(clampCaption(120, 200, 200, CAP, scr)).toEqual({ x: 120, y: 200 });
  });
});
