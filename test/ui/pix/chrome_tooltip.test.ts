/**
 * U1 oracles — window chrome geometry (spec 47 §1) and tooltip sizing /
 * positioning / hover delay (spec 47 §5). Ports of widget_type.h:52-60 (chrome
 * widget order), misc_gui.cpp:622-641 (OnInitialPosition) and the
 * gui.hover_delay_ms default (gui_settings.ini:195).
 */
import { describe, it, expect } from 'vitest';
import {
  chromeBoxes, chromeAt, captionTextX, captionTextW,
  CHROME_CLOSE, CHROME_SHADE, CHROME_DEFSIZE, CHROME_STICKY, CHROME_RESIZE,
  TITLE_H, BOX,
} from '../../../src/ui/pix/chrome';
import {
  tooltipSize, tooltipPosition, wrapTooltip, HoverTracker, HOVER_DELAY_MS,
  TOOLTIP_MAX_W,
} from '../../../src/ui/pix/tooltip';
import type { Screen } from '../../../src/ui/pix/placement';

const scr: Screen = { width: 800, height: 600, toolbarY: 40, statusY: 566 };
const opts = { resizable: true, shaded: false, sticky: false };

describe('chromeBoxes (widget_type.h:52-60 order)', () => {
  it('puts the closebox at the caption left and the right group in upstream order', () => {
    const boxes = chromeBoxes(100, 50, 300, 200, opts);
    const byId = (id: number) => boxes.find((b) => b.id === id)!;
    expect(byId(CHROME_CLOSE).x).toBeLessThan(byId(CHROME_SHADE).x);
    // Right group, inward from the edge: sticky outermost, then defsize, shade.
    expect(byId(CHROME_SHADE).x).toBeLessThan(byId(CHROME_DEFSIZE).x);
    expect(byId(CHROME_DEFSIZE).x).toBeLessThan(byId(CHROME_STICKY).x);
    expect(byId(CHROME_STICKY).x + BOX).toBeLessThanOrEqual(100 + 300);
  });

  it('keeps every caption box inside the title bar', () => {
    const boxes = chromeBoxes(0, 0, 300, 200, opts).filter((b) => b.id !== CHROME_RESIZE);
    for (const b of boxes) {
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.h).toBeLessThanOrEqual(TITLE_H);
    }
  });

  it('places the resize grip at the bottom-right, and only when resizable', () => {
    const grip = chromeBoxes(10, 20, 300, 200, opts).find((b) => b.id === CHROME_RESIZE)!;
    expect(grip.x + grip.w).toBe(10 + 300);
    expect(grip.y + grip.h).toBe(20 + 200);
    expect(chromeBoxes(10, 20, 300, 200, { ...opts, resizable: false })
      .some((b) => b.id === CHROME_RESIZE)).toBe(false);
  });

  it('hides the resize grip while shaded (there is no body to resize)', () => {
    expect(chromeBoxes(0, 0, 300, TITLE_H, { ...opts, shaded: true })
      .some((b) => b.id === CHROME_RESIZE)).toBe(false);
  });

  it('hit-tests a point to its box, and misses between boxes', () => {
    const boxes = chromeBoxes(0, 0, 300, 200, opts);
    const close = boxes.find((b) => b.id === CHROME_CLOSE)!;
    expect(chromeAt(boxes, close.x + 1, close.y + 1)?.id).toBe(CHROME_CLOSE);
    expect(chromeAt(boxes, 150, 8)).toBeUndefined();
  });

  it('reserves caption text space clear of both chrome groups', () => {
    const w = 300;
    const boxes = chromeBoxes(0, 0, w, 200, opts);
    const textEnd = captionTextX(0) + captionTextW(w);
    const shade = boxes.find((b) => b.id === CHROME_SHADE)!;
    expect(captionTextX(0)).toBeGreaterThanOrEqual(BOX);
    expect(textEnd).toBeLessThanOrEqual(shade.x);
  });
});

describe('tooltip sizing + wrapping (misc_gui.cpp:643-656)', () => {
  it('caps the text width at 194px, wrapping onto more lines', () => {
    const long = 'word '.repeat(40).trim();
    const size = tooltipSize(long);
    expect(size.w).toBeLessThanOrEqual(TOOLTIP_MAX_W + 8);
    expect(size.lines.length).toBeGreaterThan(1);
  });

  it('keeps a short string on one line', () => {
    expect(wrapTooltip('Close window')).toEqual(['Close window']);
  });
});

describe('tooltipPosition (misc_gui.cpp:622-641)', () => {
  it('sits below the cursor by default', () => {
    const size = { w: 100, h: 20 };
    const p = tooltipPosition({ x: 400, y: 300 }, size, scr);
    expect(p.y).toBeGreaterThan(300);
    expect(p.x).toBe(400 - (size.w >> 1));
  });

  it('flips above the cursor near the bottom edge', () => {
    const size = { w: 100, h: 40 };
    const p = tooltipPosition({ x: 400, y: 555 }, size, scr);
    expect(p.y + size.h).toBeLessThanOrEqual(scr.statusY - 2);
  });

  it('clamps horizontally at both screen edges', () => {
    const size = { w: 120, h: 20 };
    expect(tooltipPosition({ x: 2, y: 300 }, size, scr).x).toBe(0);
    expect(tooltipPosition({ x: 798, y: 300 }, size, scr).x).toBe(scr.width - size.w);
  });
});

describe('HoverTracker (gui.hover_delay_ms = 250, gui_settings.ini:195)', () => {
  it('reports nothing before the delay and the key after it', () => {
    const h = new HoverTracker();
    h.move(10, 10, 'w1:btn', 1000);
    expect(h.poll(1000 + HOVER_DELAY_MS - 1)).toBeNull();
    expect(h.poll(1000 + HOVER_DELAY_MS)).toBe('w1:btn');
  });

  it('restarts the timer when the pointer moves to a different widget', () => {
    const h = new HoverTracker();
    h.move(10, 10, 'w1:a', 1000);
    h.move(10, 10, 'w1:b', 1200);
    expect(h.poll(1249)).toBeNull();
    expect(h.poll(1450)).toBe('w1:b');
  });

  it('restarts the timer when the pointer moves more than the jitter tolerance', () => {
    const h = new HoverTracker();
    h.move(10, 10, 'w1:a', 1000);
    h.move(40, 10, 'w1:a', 1100);
    expect(h.poll(1300)).toBeNull();
    expect(h.poll(1350)).toBe('w1:a');
  });

  it('cancel() suppresses a hover that had already elapsed', () => {
    const h = new HoverTracker();
    h.move(10, 10, 'w1:a', 1000);
    h.cancel();
    expect(h.poll(5000)).toBeNull();
  });

  it('reports nothing when the pointer is over no tooltip-bearing widget', () => {
    const h = new HoverTracker();
    h.move(10, 10, null, 1000);
    expect(h.poll(9999)).toBeNull();
  });
});
