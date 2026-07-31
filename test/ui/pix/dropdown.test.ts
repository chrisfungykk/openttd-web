/**
 * U1 oracles — dropdown popup sizing / placement / hit-test (spec 47 §4).
 * Ports of dropdown.cpp GetDropDownListDimension (:379), FitAvailableHeight
 * (:155), UpdateSizeAndPosition (:170) and GetDropDownItem (:233).
 */
import { describe, it, expect } from 'vitest';
import {
  listDimension, fitAvailableHeight, placeDropdown, dropdownItemAt,
  DD_LIST, DD_TEXT, DD_ROW_H, DD_SCROLLBAR_W, type DropdownItem,
} from '../../../src/ui/pix/dropdown';
import type { Screen, Rect } from '../../../src/ui/pix/placement';

const scr: Screen = { width: 800, height: 600, toolbarY: 40, statusY: 566 };
/** Deterministic metric so the oracles do not depend on font measurement. */
const measure = (s: string): number => s.length * 6;
const items = (n: number, label = 'item'): DropdownItem[] =>
  Array.from({ length: n }, (_, i) => ({ label: `${label}${i}`, value: i }));

describe('listDimension (dropdown.cpp:379-390)', () => {
  it('sums item heights and takes the widest label plus dropdowntext padding', () => {
    const d = listDimension(items(4), DD_ROW_H, measure);
    expect(d.h).toBe(4 * DD_ROW_H);
    expect(d.w).toBe('item0'.length * 6 + DD_TEXT.h);
  });
});

describe('fitAvailableHeight (dropdown.cpp:155-163)', () => {
  it('is a no-op when the list already fits', () => {
    const list = { w: 60, h: 40 };
    const desired = { w: 62, h: 44 };
    expect(fitAvailableHeight(desired, list, 4, 200)).toEqual(desired);
  });

  it('crops to whole rows and drops the scrollbar allowance off the width', () => {
    const list = { w: 60, h: 10 * DD_ROW_H };
    const desired = { w: 60 + DD_SCROLLBAR_W + 8, h: list.h + DD_LIST.v };
    const fitted = fitAvailableHeight(desired, list, 10, 5 * DD_ROW_H);
    const rows = Math.floor((5 * DD_ROW_H - DD_LIST.v) / DD_ROW_H);
    expect(fitted.h).toBe(rows * DD_ROW_H + DD_LIST.v);
    expect(fitted.w).toBe(desired.w - DD_SCROLLBAR_W);
  });

  it('always keeps at least one row', () => {
    const list = { w: 60, h: 10 * DD_ROW_H };
    const fitted = fitAvailableHeight({ w: 60, h: list.h }, list, 10, 4);
    expect(fitted.h).toBe(DD_ROW_H + DD_LIST.v);
  });
});

describe('placeDropdown (dropdown.cpp:170-215)', () => {
  const button: Rect = { x: 100, y: 200, w: 90, h: 16 };

  it('opens below the button by default, left-aligned to it', () => {
    const p = placeDropdown(button, items(4), scr, DD_ROW_H, measure);
    expect(p.above).toBe(false);
    expect(p.y).toBe(button.y + button.h + 1);
    expect(p.x).toBe(button.x);
    expect(p.h).toBe(4 * DD_ROW_H + DD_LIST.v);
  });

  it('is at least as wide as its button', () => {
    const p = placeDropdown(button, items(2, 'x'), scr, DD_ROW_H, measure);
    expect(p.w).toBe(button.w);
  });

  it('flips above when the list does not fit below and there is more room above', () => {
    const low: Rect = { x: 100, y: 520, w: 90, h: 16 };
    const p = placeDropdown(low, items(10), scr, DD_ROW_H, measure);
    expect(p.above).toBe(true);
    expect(p.y).toBe(low.y - p.h);
    expect(p.y).toBeGreaterThanOrEqual(scr.toolbarY);
  });

  it('shows a scrollbar exactly when the list had to be cropped', () => {
    expect(placeDropdown(button, items(4), scr, DD_ROW_H, measure).scrolls).toBe(false);
    const tall = placeDropdown({ x: 100, y: 520, w: 90, h: 16 }, items(80), scr, DD_ROW_H, measure);
    expect(tall.scrolls).toBe(true);
  });

  it('keeps a wide popup on screen when its button sits near the right edge', () => {
    const right: Rect = { x: 760, y: 200, w: 30, h: 16 };
    const p = placeDropdown(right, items(3, 'a-very-long-label'), scr, DD_ROW_H, measure);
    expect(p.x + p.w).toBeLessThanOrEqual(scr.width);
  });
});

describe('dropdownItemAt (dropdown.cpp:233-250)', () => {
  const list = items(6);

  it('resolves a y offset to the row under it', () => {
    expect(dropdownItemAt(DD_LIST.v / 2 + 1, 0, list)).toBe(0);
    expect(dropdownItemAt(DD_LIST.v / 2 + DD_ROW_H + 1, 0, list)).toBe(1);
  });

  it('offsets by the scroll position', () => {
    expect(dropdownItemAt(DD_LIST.v / 2 + 1, 3, list)).toBe(3);
  });

  it('returns null above the list and past the last item', () => {
    expect(dropdownItemAt(-1, 0, list)).toBeNull();
    expect(dropdownItemAt(DD_LIST.v / 2 + 20 * DD_ROW_H, 0, list)).toBeNull();
  });

  it('returns null for a disabled item (upstream disabled_mask)', () => {
    const withDisabled: DropdownItem[] = [
      { label: 'a', value: 0 },
      { label: 'b', value: 1, disabled: true },
    ];
    expect(dropdownItemAt(DD_LIST.v / 2 + DD_ROW_H + 1, 0, withDisabled)).toBeNull();
  });
});
