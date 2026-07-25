/**
 * UI-I1 — live-window refresh model. The pix window engine gains a `refresh`
 * provider hook (PixWindow.applyContent + PixWindowManager.refresh): open
 * windows re-read their data source on the day boundary and rebuild leaves,
 * mirroring OTTD OnPaint/OnInvalidateData (windows re-read state each draw).
 */

import { describe, expect, it } from 'vitest';
import { PixWindow, PixWindowManager } from '../../src/ui/pix/window';
import { vbox, label } from '../../src/ui/pix/widget';
import type { NWidgetPart } from '../../src/ui/pix/types';

const build = (rows: string[]): NWidgetPart =>
  vbox(
    rows.map((s, i) => label(s, { id: 100 + i, minWidth: 80, minHeight: 14 })),
    { space: 2, pad: [3, 3, 3, 3] },
  );

describe('UI-I1 live windows', () => {
  it('provider re-called on refresh rebuilds the leaves from fresh data', () => {
    let tick = 0;
    const provider = (): string[] => [`profit ${tick}`, `cars ${tick + 1}`];
    const win = new PixWindow(build(provider()), { title: 'Fleet', x: 10, y: 10 });
    win.refresh = (): void => win.applyContent(build(provider()));

    expect(win.widgetRect(100)?.text).toBe('profit 0');
    expect(win.widgetRect(101)?.text).toBe('cars 1');

    tick = 5;
    win.refresh();
    expect(win.widgetRect(100)?.text).toBe('profit 5');
    expect(win.widgetRect(101)?.text).toBe('cars 6');
  });

  it('an unchanged provider yields identical leaves (no churn)', () => {
    const provider = (): string[] => ['a', 'b', 'c'];
    const win = new PixWindow(build(provider()), { title: 'T', x: 0, y: 0 });
    win.refresh = (): void => win.applyContent(build(provider()));

    const before = [100, 101, 102].map((id) => win.widgetRect(id));
    win.refresh();
    const after = [100, 101, 102].map((id) => win.widgetRect(id));
    expect(after).toEqual(before);
    expect(win.w).toBeGreaterThan(0);
  });

  it('a growing provider grows the window in place (position preserved)', () => {
    let n = 2;
    const provider = (): string[] => Array.from({ length: n }, (_, i) => `row ${i}`);
    const win = new PixWindow(build(provider()), { title: 'T', x: 40, y: 50 });
    win.refresh = (): void => win.applyContent(build(provider()));
    const h0 = win.h;

    n = 6;
    win.refresh();
    expect(win.h).toBeGreaterThan(h0);
    expect(win.x).toBe(40);
    expect(win.y).toBe(50);
  });

  it('manager.refresh() drives every open window and skips closed ones', () => {
    const mgr = new PixWindowManager({
      setHitTest: () => {},
      onPointer: () => {},
      onWheel: () => {},
    } as unknown as ConstructorParameters<typeof PixWindowManager>[0]);
    let a = 0;
    let b = 0;
    const wa = new PixWindow(build(['x']), { title: 'A', x: 0, y: 0 });
    wa.refresh = (): void => { a++; };
    const wb = new PixWindow(build(['y']), { title: 'B', x: 0, y: 0 });
    wb.refresh = (): void => { b++; };
    mgr.add(wa);
    mgr.add(wb);

    mgr.refresh();
    expect(a).toBe(1);
    expect(b).toBe(1);

    wb.close();
    mgr.refresh();
    expect(a).toBe(2);
    expect(b).toBe(1); // closed → skipped
  });
});
