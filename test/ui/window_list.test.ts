/**
 * UI-I3 — scrollable list window wiring. Drives the window's wheel / row-click /
 * thumb-drag handlers directly (no canvas) to confirm the scroll model is wired
 * into row hit-testing: after wheeling, a click on the first visible slot
 * reports the correctly-offset item index.
 */

import { describe, expect, it } from 'vitest';
import { openListWindow } from '../../src/ui/pix/window_list';
import type { PixWindowManager } from '../../src/ui/pix/window';

const stubMgr = { add: (w: unknown): unknown => w } as unknown as PixWindowManager;

describe('UI-I3 scrollable list window', () => {
  it('a row click reports the item index, offset by the wheel scroll', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `row ${i}`);
    const clicked: number[] = [];
    const win = openListWindow(stubMgr, () => rows, {
      title: 'List',
      rowH: 14,
      visibleRows: 10,
      onRowClick: (i) => clicked.push(i),
    });

    // Click the first visible slot before scrolling → item 0.
    win.handleClick(800, 0, 0);
    expect(clicked).toEqual([0]);

    // Wheel down one notch (step 3) then click the first slot → item 3.
    win.onWheel!(120);
    win.handleClick(800, 0, 0);
    expect(clicked).toEqual([0, 3]);

    // Clicking a lower slot adds the row offset within the page.
    win.handleClick(800, 0, 14 * 2); // third visible slot
    expect(clicked).toEqual([0, 3, 5]);
  });

  it('a click past the last item is ignored', () => {
    const rows = ['a', 'b'];
    const clicked: number[] = [];
    const win = openListWindow(stubMgr, () => rows, {
      title: 'L',
      rowH: 14,
      visibleRows: 10,
      onRowClick: (i) => clicked.push(i),
    });
    win.handleClick(800, 0, 14 * 5); // slot 5, but only 2 items
    expect(clicked).toEqual([]);
  });
});
