/**
 * Pixel widget engine — pure layout oracles (spec docs/spec/30-widgets.md §2-3).
 * Values derived from the upstream-faithful smallest-size / assign-position rules.
 */
import { describe, it, expect } from 'vitest';
import { computeSmallestSize, assignLayout } from '../../../src/ui/pix/layout';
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
