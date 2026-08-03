/**
 * Window chrome boxes (U1) — close / shade / defsize / sticky / resize.
 *
 * Upstream lays these out as widgets in the caption row in a fixed order
 * (widget_type.h:52-60): WWT_CLOSEBOX, WWT_CAPTION, [WWT_DEBUGBOX,]
 * WWT_SHADEBOX, WWT_DEFSIZEBOX, WWT_STICKYBOX, with WWT_RESIZEBOX at the
 * bottom-right. We own them as chrome rather than content widgets so no content
 * widget can shadow them in the hit-test, and give them a private negative id
 * space. Dimensions follow window_gui.h:85-88 + WidgetDimensions::unscaled
 * (:93-123). Spec docs/spec/47-window-system.md §1.
 *
 * Pure geometry — unit-testable without a canvas.
 */

import { str } from '../lang/strings';

/** Chrome widget ids (negative — content ids are non-negative). */
export const CHROME_CLOSE = -1;
export const CHROME_SHADE = -2;
export const CHROME_DEFSIZE = -3;
export const CHROME_STICKY = -4;
export const CHROME_RESIZE = -5;

export type ChromeId =
  | typeof CHROME_CLOSE
  | typeof CHROME_SHADE
  | typeof CHROME_DEFSIZE
  | typeof CHROME_STICKY
  | typeof CHROME_RESIZE;

/** Caption height — ≥ upstream WD_CAPTION_HEIGHT (14, window_gui.h:87). */
export const TITLE_H = 16;
/** Chrome box side. Upstream: WD_CLOSEBOX_WIDTH 11 + closebox padding. */
export const BOX = 14;
/** Upstream WD_RESIZEBOX_WIDTH (window_gui.h:85). */
export const RESIZE_W = 12;

export interface ChromeBox {
  id: ChromeId;
  x: number;
  y: number;
  w: number;
  h: number;
  glyph: string;
  tooltip: string;
}

export interface ChromeOpts {
  /** A resize grip is only drawn for windows whose layout can grow. */
  resizable: boolean;
  shaded: boolean;
  sticky: boolean;
}

/**
 * Chrome boxes for a window at (x,y) of width `w` and height `h`.
 * Closebox at the caption's left edge, then shade / defsize / sticky
 * right-aligned in upstream's order (sticky outermost), and the resize grip at
 * the bottom-right (suppressed while shaded — there is no body to resize).
 */
export function chromeBoxes(
  x: number,
  y: number,
  w: number,
  h: number,
  o: ChromeOpts,
): ChromeBox[] {
  const pad = Math.floor((TITLE_H - BOX) / 2);
  const cy = y + pad;
  const out: ChromeBox[] = [
    { id: CHROME_CLOSE, x: x + pad, y: cy, w: BOX, h: BOX, glyph: '×', tooltip: str('STR_CLOSE_WINDOW') },
  ];
  // Right group, laid out inward from the right edge: sticky, defsize, shade.
  let rx = x + w - pad - BOX;
  out.push({
    id: CHROME_STICKY,
    x: rx, y: cy, w: BOX, h: BOX,
    glyph: o.sticky ? '📌' : '⚲',
    tooltip: str('STR_PIN_WINDOW'),
  });
  rx -= BOX + 1;
  out.push({
    id: CHROME_DEFSIZE, x: rx, y: cy, w: BOX, h: BOX,
    glyph: '▫', tooltip: str('STR_DEFAULT_SIZE'),
  });
  rx -= BOX + 1;
  out.push({
    id: CHROME_SHADE, x: rx, y: cy, w: BOX, h: BOX,
    glyph: o.shaded ? '▼' : '▲', tooltip: o.shaded ? 'Unshade' : 'Shade window',
  });
  if (o.resizable && !o.shaded) {
    out.push({
      id: CHROME_RESIZE,
      x: x + w - RESIZE_W,
      y: y + h - RESIZE_W,
      w: RESIZE_W,
      h: RESIZE_W,
      glyph: '◢',
      tooltip: str('STR_RESIZE_WINDOW'),
    });
  }
  return out;
}

/** Left edge of the caption text — right of the closebox. */
export function captionTextX(x: number): number {
  return x + Math.floor((TITLE_H - BOX) / 2) + BOX + 2;
}

/**
 * Width the caption text may use before the right-hand chrome group.
 * Three boxes plus their 1px gaps plus the outer pad.
 */
export function captionTextW(w: number): number {
  const pad = Math.floor((TITLE_H - BOX) / 2);
  const rightGroup = BOX * 3 + 2 + pad;
  return Math.max(0, w - (pad + BOX + 2) - rightGroup);
}

/** Chrome box under a point, or undefined. */
export function chromeAt(boxes: readonly ChromeBox[], px: number, py: number): ChromeBox | undefined {
  return boxes.find((b) => px >= b.x && px < b.x + b.w && py >= b.y && py < b.y + b.h);
}
