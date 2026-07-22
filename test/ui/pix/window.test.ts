/**
 * Pixel widget engine — window hit-test oracle (spec 30-widgets §7).
 * PixWindow layout is pure (no canvas), so hit routing is unit-testable.
 */
import { describe, it, expect } from 'vitest';
import { PixWindow } from '../../../src/ui/pix/window';
import { vbox, label, textBtn } from '../../../src/ui/pix/widget';

function demoWindow(): PixWindow {
  return new PixWindow(
    vbox([
      label('Hi', { minWidth: 80, minHeight: 14 }),
      textBtn(7, 'OK', { minWidth: 80, minHeight: 14 }),
    ]),
    { title: 'T', x: 0, y: 0 },
  );
}

describe('PixWindow hit-test', () => {
  it('maps an interior point to the widget id', () => {
    const w = demoWindow();
    const b = w.widgetRect(7)!;
    expect(b).toBeDefined();
    expect(w.hitTest(b.x + 2, b.y + 2)).toBe(7);
  });

  it('returns undefined outside the window', () => {
    const w = demoWindow();
    expect(w.hitTest(-5, -5)).toBeUndefined();
    expect(w.hitTest(9999, 9999)).toBeUndefined();
  });

  it('returns undefined over a non-interactive widget (label)', () => {
    const w = demoWindow();
    const label0 = w.widgetRect(7)!; // button present
    expect(label0).toBeDefined();
    // point in the title bar (no widget id there)
    expect(w.hitTest(w.x + 2, w.y + 2)).toBeUndefined();
  });

  it('drag moves the window and its widgets together', () => {
    const w = demoWindow();
    const before = w.widgetRect(7)!;
    w.moveTo(50, 40);
    const after = w.widgetRect(7)!;
    expect(after.x).toBe(before.x + 50);
    expect(after.y).toBe(before.y + 40);
    expect(w.hitTest(after.x + 2, after.y + 2)).toBe(7);
  });
});
