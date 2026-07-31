/**
 * U1 oracles — PixWindow shade / resize / default-size behaviour (spec 47 §1.1)
 * and the geometry store (§3). Ports of window.cpp SetShaded (:1023-1042) and
 * ResizeWindow (:2099-2133).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { PixWindow, TITLE_H } from '../../../src/ui/pix/window';
import { vbox, hbox, label, textBtn } from '../../../src/ui/pix/widget';
import {
  loadGeometry, saveGeometry, clearGeometry, loadStore,
} from '../../../src/ui/pix/window_store';

function demo(resizable = true): PixWindow {
  return new PixWindow(
    vbox([
      label('Hi', { minWidth: 120, minHeight: 14 }),
      hbox([textBtn(7, 'OK', { minWidth: 120, minHeight: 14, fill: { x: 1, y: 0 } })]),
    ]),
    { title: 'T', x: 0, y: 0, resizable },
  );
}

describe('PixWindow shading (window.cpp:1023-1042)', () => {
  it('rolls up to just the caption and drops the content leaves', () => {
    const w = demo();
    const full = w.h;
    w.setShaded(true);
    expect(w.h).toBe(TITLE_H);
    expect(w.widgetRect(7)).toBeUndefined();
    expect(w.hitTest(w.x + 4, w.y + TITLE_H + 4)).toBeUndefined();
    w.setShaded(false);
    expect(w.h).toBe(full);
    expect(w.widgetRect(7)).toBeDefined();
  });

  it('restores the user-resized height, not the smallest one', () => {
    const w = demo();
    w.resizeTo(300, 260);
    w.setShaded(true);
    w.setShaded(false);
    expect(w.h).toBe(260);
  });
});

describe('PixWindow resize (ResizeWindow, window.cpp:2099-2133)', () => {
  it('never shrinks below the smallest layout size', () => {
    const w = demo();
    const smallestW = w.w;
    const smallestH = w.h;
    w.resizeTo(10, 10);
    expect(w.w).toBe(smallestW);
    expect(w.h).toBe(smallestH);
  });

  it('grows fill widgets into the surplus (spec 30 §3 distribution)', () => {
    const w = demo();
    const before = w.widgetRect(7)!.w;
    w.resizeTo(w.w + 80, w.h + 40);
    expect(w.widgetRect(7)!.w).toBe(before + 80);
  });

  it('reports the new size through onResize', () => {
    const w = demo();
    let seen: [number, number] | null = null;
    w.onResize = (nw, nh): void => { seen = [nw, nh]; };
    w.resizeTo(320, 240);
    expect(seen).toEqual([320, 240]);
  });

  it('keeps the user size across a live content refresh', () => {
    const w = demo();
    w.resizeTo(320, 240);
    w.applyContent(vbox([
      label('Hi', { minWidth: 120, minHeight: 14 }),
      hbox([textBtn(7, 'OK', { minWidth: 120, minHeight: 14, fill: { x: 1, y: 0 } })]),
    ]));
    expect(w.w).toBe(320);
    expect(w.h).toBe(240);
  });

  it('resetSize() returns to the authored size and unshades (defsize box)', () => {
    const w = demo();
    const smallestW = w.w;
    const smallestH = w.h;
    w.resizeTo(400, 300);
    w.setShaded(true);
    w.resetSize();
    expect(w.w).toBe(smallestW);
    expect(w.h).toBe(smallestH);
    expect(w.shaded).toBe(false);
  });

  it('a non-resizable window offers no resize grip', () => {
    expect(demo(false).chrome().some((b) => b.id === -5)).toBe(false);
    expect(demo(true).chrome().some((b) => b.id === -5)).toBe(true);
  });
});

describe('window geometry store (spec 47 §3)', () => {
  // The store runs in a browser; provide the minimum localStorage surface.
  beforeEach(() => {
    const mem = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => mem.clear(),
      key: () => null,
      length: 0,
    } as unknown as Storage;
  });

  it('round-trips a geometry entry', () => {
    saveGeometry('fin', { x: 10, y: 20, w: 300, h: 200, sticky: true, shaded: false });
    expect(loadGeometry('fin')).toEqual({
      x: 10, y: 20, w: 300, h: 200, sticky: true, shaded: false,
    });
  });

  it('merges a partial save into the stored entry', () => {
    saveGeometry('fin', { x: 10, y: 20, w: 300, h: 200 });
    saveGeometry('fin', { x: 40, y: 50 });
    expect(loadGeometry('fin')).toMatchObject({ x: 40, y: 50, w: 300, h: 200 });
  });

  it('clears an entry', () => {
    saveGeometry('fin', { x: 1, y: 2 });
    clearGeometry('fin');
    expect(loadGeometry('fin')).toBeUndefined();
  });

  it('drops corrupt entries rather than throwing (V5 mask policy)', () => {
    localStorage.setItem(
      'ottd.windows',
      JSON.stringify({ good: { x: 1, y: 2 }, bad: { x: 'nope' }, worse: 7 }),
    );
    const s = loadStore();
    expect(s['good']).toEqual({ x: 1, y: 2 });
    expect(s['bad']).toBeUndefined();
    expect(s['worse']).toBeUndefined();
  });

  it('survives unparseable storage', () => {
    localStorage.setItem('ottd.windows', '{not json');
    expect(loadStore()).toEqual({});
  });
});
