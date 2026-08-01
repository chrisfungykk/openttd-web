/**
 * U8 oracles — the pointer gesture state machine + responsive breakpoints
 * (spec 54 §2, §4). No upstream source: OpenTTD has no touch path, so these
 * pin *our* rules, and in particular the two that make a pinch behave.
 */
import { describe, it, expect } from 'vitest';
import {
  GestureTracker, layoutMode, menubarCollapsed, menuLabelsHidden,
  PINCH_DEADZONE, TAP_SLOP, TAP_MS, TABLET_BREAKPOINT, WIDE_BREAKPOINT,
} from '../../src/ui/gestures';

describe('GestureTracker phases', () => {
  it('starts idle and reports contact count', () => {
    const g = new GestureTracker();
    expect(g.phase).toBe('idle');
    expect(g.count).toBe(0);
    g.down({ id: 1, x: 0, y: 0 });
    expect(g.phase).toBe('drag');
    g.down({ id: 2, x: 100, y: 0 });
    expect(g.phase).toBe('pinch');
    expect(g.count).toBe(2);
  });

  it('a third contact does not disturb the pinch', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 });
    g.down({ id: 3, x: 50, y: 50 });
    expect(g.phase).toBe('pinch');
  });

  it('clear drops everything', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.clear();
    expect(g.phase).toBe('idle');
  });
});

describe('one-finger drag', () => {
  it('reports the delta since the previous move', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 10, y: 10 });
    expect(g.move({ id: 1, x: 30, y: 15 })).toMatchObject({ phase: 'drag', dx: 20, dy: 5 });
    expect(g.move({ id: 1, x: 35, y: 15 })).toMatchObject({ dx: 5, dy: 0 });
  });

  it('ignores a move from a contact it never saw', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    expect(g.move({ id: 99, x: 500, y: 500 })).toMatchObject({ dx: 0, dy: 0 });
  });

  it('a drag never reports a scale', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    expect(g.move({ id: 1, x: 80, y: 80 }).scale).toBe(1);
  });
});

describe('pinch', () => {
  it('scales relative to the pinch START, not the previous move', () => {
    // This is the property that keeps a long gesture from drifting: each move
    // is measured against the initial separation.
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 }); // start distance 100
    expect(g.move({ id: 2, x: 200, y: 0 }).scale).toBeCloseTo(2, 5);
    // Moving back to 150 is 1.5× the *start*, not 0.75× the previous move.
    expect(g.move({ id: 2, x: 150, y: 0 }).scale).toBeCloseTo(1.5, 5);
    expect(g.move({ id: 2, x: 100, y: 0 }).scale).toBeCloseTo(1, 5);
  });

  it('fingers together scales below 1', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 });
    expect(g.move({ id: 2, x: 50, y: 0 }).scale).toBeCloseTo(0.5, 5);
  });

  it('the deadzone suppresses jitter from two still fingers', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 });
    // A 1px wobble is well inside the deadzone.
    expect(g.move({ id: 2, x: 101, y: 0 }).scale).toBe(1);
    // A real spread is not.
    expect(g.move({ id: 2, x: 130, y: 0 }).scale).toBeGreaterThan(1 + PINCH_DEADZONE);
  });

  it('reports the midpoint drift so a pinch can pan as it zooms', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 }); // midpoint 50,0
    // Slide both fingers right by 20 without changing the separation.
    g.move({ id: 1, x: 20, y: 0 });
    const u = g.move({ id: 2, x: 120, y: 0 });
    expect(u.scale).toBeCloseTo(1, 5);
    // The midpoint went 50 → 60 → 70, so the two moves report +10 each.
    expect(u.dx).toBeCloseTo(10, 5);
  });
});

describe('lifting one finger of two', () => {
  it('re-bases the drag on the surviving contact', () => {
    // Without the re-base the next move reports a delta from a position the
    // remaining finger never held, and the camera jumps by the finger gap.
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 200, y: 0 });
    expect(g.up(2).phase).toBe('drag');
    // Finger 1 is at x=0. Moving it to x=10 must report +10, not +10-100.
    expect(g.move({ id: 1, x: 10, y: 0 }).dx).toBeCloseTo(10, 5);
  });

  it('going back to two fingers starts a fresh pinch baseline', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    g.down({ id: 2, x: 100, y: 0 });
    g.move({ id: 2, x: 200, y: 0 }); // scale 2 against the first baseline
    g.up(2);
    g.down({ id: 3, x: 50, y: 0 }); // new baseline: 50
    expect(g.move({ id: 3, x: 100, y: 0 }).scale).toBeCloseTo(2, 5);
  });

  it('lifting the last contact returns to idle', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 });
    expect(g.up(1).phase).toBe('idle');
  });
});

describe('tap classification', () => {
  it('a short, still contact is a tap', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 100, y: 100 }, 0);
    g.move({ id: 1, x: 102, y: 101 });
    expect(g.up(1, 100).tap).toBe(true);
  });

  it('a contact that moved beyond the slop is not a tap', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 100, y: 100 }, 0);
    g.move({ id: 1, x: 100 + TAP_SLOP + 5, y: 100 });
    expect(g.up(1, 100).tap).toBe(false);
  });

  it('a contact held too long is not a tap', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 100, y: 100 }, 0);
    expect(g.up(1, TAP_MS + 50).tap).toBe(false);
  });

  it('lifting one finger of a pinch is never a tap', () => {
    const g = new GestureTracker();
    g.down({ id: 1, x: 0, y: 0 }, 0);
    g.down({ id: 2, x: 100, y: 0 }, 0);
    expect(g.up(2, 10).tap).toBe(false);
  });

  it('an unknown id is not a tap', () => {
    const g = new GestureTracker();
    expect(g.up(42, 0).tap).toBe(false);
  });
});

describe('responsive breakpoints (spec 54 §4)', () => {
  it('classifies the three modes', () => {
    expect(layoutMode(1400)).toBe('wide');
    expect(layoutMode(WIDE_BREAKPOINT)).toBe('wide');
    expect(layoutMode(WIDE_BREAKPOINT - 1)).toBe('tablet');
    expect(layoutMode(TABLET_BREAKPOINT)).toBe('tablet');
    expect(layoutMode(TABLET_BREAKPOINT - 1)).toBe('narrow');
    expect(layoutMode(320)).toBe('narrow');
  });

  it('the menubar collapses only in narrow mode', () => {
    expect(menubarCollapsed(1400)).toBe(false);
    expect(menubarCollapsed(800)).toBe(false);
    expect(menubarCollapsed(600)).toBe(true);
  });

  it('labels hide below the wide breakpoint', () => {
    expect(menuLabelsHidden(1400)).toBe(false);
    expect(menuLabelsHidden(800)).toBe(true);
    expect(menuLabelsHidden(600)).toBe(true);
  });
});
