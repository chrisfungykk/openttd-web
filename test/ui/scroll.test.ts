/**
 * UI-I3 — scrollbar model (widget.cpp Scrollbar). Pure list-scroll maths tested
 * independent of the canvas: clamp, wheel-step, visible range, row-from-click,
 * thumb geometry, and the thumb-drag inverse.
 */

import { describe, expect, it } from 'vitest';
import {
  maxScroll,
  clampScroll,
  scrollByRows,
  wheelDeltaToRows,
  visibleRange,
  rowFromY,
  thumbMetrics,
  posFromThumbY,
  MIN_THUMB,
} from '../../src/ui/pix/scroll';

describe('UI-I3 scroll model', () => {
  it('maxScroll / clamp bound the top position', () => {
    expect(maxScroll(10, 4)).toBe(6);
    expect(maxScroll(3, 4)).toBe(0); // everything fits
    expect(clampScroll(-2, 10, 4)).toBe(0);
    expect(clampScroll(99, 10, 4)).toBe(6);
    expect(clampScroll(3, 10, 4)).toBe(3);
  });

  it('scrollByRows steps and clamps', () => {
    expect(scrollByRows(0, 3, 10, 4)).toBe(3);
    expect(scrollByRows(5, 3, 10, 4)).toBe(6); // clamps at max
    expect(scrollByRows(2, -5, 10, 4)).toBe(0);
  });

  it('wheelDeltaToRows maps a notch to ±step', () => {
    expect(wheelDeltaToRows(120)).toBe(3);
    expect(wheelDeltaToRows(-120)).toBe(-3);
    expect(wheelDeltaToRows(0)).toBe(0);
    expect(wheelDeltaToRows(5, 1)).toBe(1);
  });

  it('visibleRange is the half-open window of shown items', () => {
    expect(visibleRange(0, 4, 10)).toEqual([0, 4]);
    expect(visibleRange(7, 4, 10)).toEqual([6, 10]); // clamped, last page
    expect(visibleRange(0, 20, 5)).toEqual([0, 5]); // all fit
  });

  it('rowFromY resolves a click to an item, null past the end', () => {
    // panelTop 100, rowH 14, pos 2, count 10
    expect(rowFromY(100, 100, 14, 2, 10)).toBe(2); // first visible row
    expect(rowFromY(100 + 14, 100, 14, 2, 10)).toBe(3);
    expect(rowFromY(99, 100, 14, 2, 10)).toBeNull(); // above panel
    // a click far below, on a row index >= count → null
    expect(rowFromY(100 + 14 * 50, 100, 14, 2, 10)).toBeNull();
  });

  it('thumbMetrics sizes the slider by cap/count and positions by pos/max', () => {
    // all fits → full-height thumb at top
    expect(thumbMetrics(4, 4, 0, 100)).toEqual({ y: 0, h: 100 });
    // half visible → ~half thumb; top at 0, bottom at max
    const top = thumbMetrics(10, 5, 0, 100);
    expect(top.h).toBe(50);
    expect(top.y).toBe(0);
    const bot = thumbMetrics(10, 5, 5, 100);
    expect(bot.h).toBe(50);
    expect(bot.y).toBe(50); // trackPx - h
    // huge list keeps a minimum grip
    expect(thumbMetrics(10000, 5, 0, 100).h).toBe(MIN_THUMB);
  });

  it('posFromThumbY inverts the thumb drag', () => {
    // dragging the thumb to the bottom → max scroll
    expect(posFromThumbY(50, 10, 5, 100)).toBe(5);
    expect(posFromThumbY(0, 10, 5, 100)).toBe(0);
    expect(posFromThumbY(25, 10, 5, 100)).toBe(3); // halfway-ish → round(2.5)=3
    // everything fits → always 0
    expect(posFromThumbY(40, 4, 4, 100)).toBe(0);
  });
});
