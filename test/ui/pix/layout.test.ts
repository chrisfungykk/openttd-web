/**
 * Pixel widget engine — pure layout oracles (spec docs/spec/30-widgets.md §2-3).
 * Values derived from the upstream-faithful smallest-size / assign-position rules.
 */
import { describe, it, expect } from 'vitest';
import { computeSmallestSize, assignLayout, effectiveFill } from '../../../src/ui/pix/layout';
import type { NWidgetPart } from '../../../src/ui/pix/types';

const vbox: NWidgetPart = {
  type: 'vcontainer',
  children: [
    { type: 'label', minWidth: 100, minHeight: 14, text: 'Title' },
    { type: 'textbtn', id: 1, minWidth: 60, minHeight: 12, fill: { x: 1, y: 0 } },
  ],
};

describe('computeSmallestSize', () => {
  it('vertical container stacks heights, max width (default sep 0)', () => {
    expect(computeSmallestSize(vbox)).toEqual({ w: 100, h: 26 });
  });

  it('horizontal container sums widths, max height', () => {
    const hbox: NWidgetPart = {
      type: 'hcontainer',
      children: [
        { type: 'textbtn', minWidth: 30, minHeight: 12 },
        { type: 'textbtn', minWidth: 40, minHeight: 16 },
      ],
    };
    expect(computeSmallestSize(hbox)).toEqual({ w: 70, h: 16 });
  });

  it('explicit space adds inter-child gaps', () => {
    const hbox: NWidgetPart = {
      type: 'hcontainer',
      space: 6,
      children: [
        { type: 'textbtn', minWidth: 30, minHeight: 12 },
        { type: 'textbtn', minWidth: 40, minHeight: 12 },
        { type: 'textbtn', minWidth: 10, minHeight: 12 },
      ],
    };
    // 30+40+10 + 2 gaps * 6 = 92
    expect(computeSmallestSize(hbox).w).toBe(92);
  });

  it('child padding widens the container', () => {
    const box: NWidgetPart = {
      type: 'vcontainer',
      children: [{ type: 'label', minWidth: 20, minHeight: 10, pad: [2, 3, 2, 3] }],
    };
    // w = 20 + (3+3) = 26 ; h = 10 + (2+2) = 14
    expect(computeSmallestSize(box)).toEqual({ w: 26, h: 14 });
  });
});

describe('assignLayout', () => {
  it('fill:x=1 button widens to container width; y stacks', () => {
    const r = assignLayout(vbox, 0, 0, 120, 26);
    const btn = r.find((wg) => wg.id === 1)!;
    expect(btn).toMatchObject({ x: 0, y: 14, w: 120, h: 12 });
  });

  it('non-fill leaf keeps its min width', () => {
    const r = assignLayout(vbox, 0, 0, 120, 26);
    const label = r.find((wg) => wg.type === 'label')!;
    expect(label.w).toBe(100);
  });

  it('surplus splits evenly across fill children on the main axis', () => {
    const hbox: NWidgetPart = {
      type: 'hcontainer',
      children: [
        { type: 'textbtn', id: 1, minWidth: 10, minHeight: 12, fill: { x: 1, y: 0 } },
        { type: 'textbtn', id: 2, minWidth: 10, minHeight: 12, fill: { x: 1, y: 0 } },
        { type: 'textbtn', id: 3, minWidth: 10, minHeight: 12 },
      ],
    };
    // smallest width 30; box 100 → surplus 70 → 35 each fill child; #3 stays 10.
    const r = assignLayout(hbox, 0, 0, 100, 12);
    expect(r.find((wg) => wg.id === 1)!.w).toBe(45);
    expect(r.find((wg) => wg.id === 2)!.w).toBe(45);
    expect(r.find((wg) => wg.id === 3)!.w).toBe(10);
    // positions are contiguous
    expect(r.find((wg) => wg.id === 2)!.x).toBe(45);
    expect(r.find((wg) => wg.id === 3)!.x).toBe(90);
  });

  it('integer remainder lands on the trailing fill child', () => {
    const hbox: NWidgetPart = {
      type: 'hcontainer',
      children: [
        { type: 'textbtn', id: 1, minWidth: 0, minHeight: 12, fill: { x: 1, y: 0 } },
        { type: 'textbtn', id: 2, minWidth: 0, minHeight: 12, fill: { x: 1, y: 0 } },
      ],
    };
    // surplus 101 over 2 fill children → 50 + 51 (remainder on trailing).
    const r = assignLayout(hbox, 0, 0, 101, 12);
    expect(r.find((wg) => wg.id === 1)!.w).toBe(50);
    expect(r.find((wg) => wg.id === 2)!.w).toBe(51);
    // total width exactly fills the box
    expect(r.find((wg) => wg.id === 1)!.w + r.find((wg) => wg.id === 2)!.w).toBe(101);
  });
});

/**
 * Fill aggregation (spec 30 §2 — upstream aggregates fill_x/fill_y upward in
 * SetupSmallestSize). U1's resizable windows are the first consumer: a fill leaf
 * nested inside a plain container has to see the window's surplus.
 */
describe('effectiveFill', () => {
  it('is a leaf\'s own flags', () => {
    expect(effectiveFill({ type: 'textbtn', fill: { x: 1, y: 0 } })).toEqual({ x: 1, y: 0 });
    expect(effectiveFill({ type: 'label' })).toEqual({ x: 0, y: 0 });
  });

  it('propagates a descendant\'s fill up through containers', () => {
    const nested: NWidgetPart = {
      type: 'vcontainer',
      children: [{
        type: 'hcontainer',
        children: [{ type: 'textbtn', id: 1, minWidth: 20, minHeight: 12, fill: { x: 1, y: 0 } }],
      }],
    };
    expect(effectiveFill(nested)).toEqual({ x: 1, y: 0 });
  });

  it('gives a nested fill leaf the whole surplus', () => {
    const nested: NWidgetPart = {
      type: 'vcontainer',
      children: [{
        type: 'hcontainer',
        children: [{ type: 'textbtn', id: 1, minWidth: 20, minHeight: 12, fill: { x: 1, y: 0 } }],
      }],
    };
    const r = assignLayout(nested, 0, 0, 100, 12);
    expect(r.find((wg) => wg.id === 1)!.w).toBe(100);
  });
});

/**
 * U3 (spec 49): a text leaf must be at least as wide as its own string —
 * upstream sizes text widgets in `UpdateWidgetSize` via `GetStringBoundingBox`
 * (widget.cpp). Found by the U3 picker screenshots: labels authored with
 * `minWidth: 0` got zero-wide rects, and their centred text drew *outside* the
 * window, over whatever sat to the left of it.
 */
describe('text leaves size from their string (widget.cpp UpdateWidgetSize)', () => {
  it('a label with no minWidth is as wide as its text', () => {
    const s = computeSmallestSize({ type: 'label', text: 'Coverage area highlight', minHeight: 14 });
    expect(s.w).toBeGreaterThan(0);
    // ~7.22px per char in the 12px monospace face, plus the frame padding.
    expect(s.w).toBeGreaterThanOrEqual('Coverage area highlight'.length * 7);
  });

  it('an explicit minWidth still wins when it is larger', () => {
    expect(computeSmallestSize({ type: 'label', text: 'ok', minWidth: 300, minHeight: 14 }).w)
      .toBe(300);
  });

  it('a leaf with no text keeps its declared minimum', () => {
    expect(computeSmallestSize({ type: 'spacer', minWidth: 40, minHeight: 0 }).w).toBe(40);
    expect(computeSmallestSize({ type: 'panel', minWidth: 0, minHeight: 10 }).w).toBe(0);
  });

  it('a vcontainer grows to its widest label, so no child can overflow it', () => {
    const root: NWidgetPart = {
      type: 'vcontainer',
      children: [
        { type: 'label', text: 'short', minHeight: 14 },
        { type: 'label', text: 'a considerably longer caption', minHeight: 14 },
      ],
    };
    const size = computeSmallestSize(root);
    const leaves = assignLayout(root, 0, 0, size.w, size.h);
    for (const l of leaves) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.x + l.w).toBeLessThanOrEqual(size.w);
    }
  });
});
