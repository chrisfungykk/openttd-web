/**
 * Hover tooltips (U1).
 *
 * Upstream: a hover held for `gui.hover_delay_ms` (default 250,
 * table/settings/gui_settings.ini:191-200) fires DispatchHoverEvent
 * (window.cpp:786-804), which opens a TooltipsWindow. Positioning is
 * TooltipsWindow::OnInitialPosition (misc_gui.cpp:622-641), sizing :643-656,
 * drawing :658-666 (black frame, light-yellow interior, centred black text).
 * Spec docs/spec/47-window-system.md §5.
 */

import type { Point, Screen } from './placement';

/** gui.hover_delay_ms default (gui_settings.ini:195). */
export const HOVER_DELAY_MS = 250;
/** ScaleGUITrad(194) at scale 1 — the tooltip text width cap (misc_gui.cpp:650). */
export const TOOLTIP_MAX_W = 194;
/** framerect.Horizontal() + fullbevel.Horizontal() = 4 + 2 (window_gui.h:93-123). */
const PAD_H = 6;
/** framerect.Vertical() + fullbevel.Vertical() = 2 + 2 … we use the same 6 for symmetry. */
const PAD_V = 6;
const LINE_H = 14;

/** Approximate width of the pix font (12px IBM Plex Mono, ~7.22px/char). */
const charW = 7.22;

/**
 * Wrap `text` to at most `maxW` px, returning the lines. Upstream measures with
 * GetStringBoundingBox / GetStringHeight; we approximate with a monospace metric
 * since the pix font is monospaced.
 */
export function wrapTooltip(text: string, maxW = TOOLTIP_MAX_W): string[] {
  const perLine = Math.max(1, Math.floor(maxW / charW));
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= perLine) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
}

export interface TooltipSize {
  w: number;
  h: number;
  lines: string[];
}

/** Tooltip box size for a text (misc_gui.cpp:643-656). */
export function tooltipSize(text: string): TooltipSize {
  const lines = wrapTooltip(text);
  const w = Math.ceil(Math.max(...lines.map((l) => l.length * charW))) + PAD_H;
  return { w, h: lines.length * LINE_H + PAD_V, lines };
}

/**
 * Position the tooltip against the cursor (OnInitialPosition,
 * misc_gui.cpp:622-641): below the cursor by 5px, clamped between the toolbar
 * and status bar, flipped above the cursor when it would run past the bottom;
 * horizontally centred on the cursor and clamped to the screen.
 */
export function tooltipPosition(
  cursor: Point,
  size: { w: number; h: number },
  scr: Screen,
  cursorH = 16,
): Point {
  const scrTop = scr.toolbarY + 2;
  const scrBot = scr.statusY - 2;
  const clamp = (v: number, lo: number, hi: number): number =>
    Math.min(Math.max(v, lo), Math.max(lo, hi));
  let y = clamp(cursor.y + cursorH + 5, scrTop, scrBot);
  if (y + size.h > scrBot) y = Math.min(cursor.y - 5, scrBot) - size.h;
  const x =
    size.w >= scr.width ? 0 : clamp(cursor.x - (size.w >> 1), 0, scr.width - size.w);
  return { x, y };
}

/** Draw the tooltip box (misc_gui.cpp:658-666 — black frame, light yellow body). */
export function drawTooltip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: TooltipSize,
): void {
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(x, y, size.w, size.h);
  ctx.fillStyle = '#fdf6ad'; // PC_LIGHT_YELLOW
  ctx.fillRect(x + 1, y + 1, size.w - 2, size.h - 2);
  ctx.font = "12px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = x + size.w / 2;
  size.lines.forEach((line, i) => {
    ctx.fillText(line, cx, y + PAD_V / 2 + i * LINE_H + LINE_H / 2);
  });
  ctx.restore();
}

/**
 * Hover-delay tracker. `move` records the pointer; `poll` returns the tooltip
 * that should be showing at time `now` (or null). Kept free of timers so the
 * render loop drives it and it stays testable.
 */
export class HoverTracker {
  private x = 0;
  private y = 0;
  private since = 0;
  private key: string | null = null;

  constructor(private delayMs = HOVER_DELAY_MS) {}

  /** Record the pointer over `key` (a window+widget identity) at time `now`. */
  move(x: number, y: number, key: string | null, now: number): void {
    if (key !== this.key || Math.abs(x - this.x) > 2 || Math.abs(y - this.y) > 2) {
      this.since = now;
      this.key = key;
    }
    this.x = x;
    this.y = y;
  }

  /** Cancel any pending hover (click, drag, window change). */
  cancel(): void {
    this.key = null;
    this.since = 0;
  }

  /** The hovered key once the delay has elapsed, else null. */
  poll(now: number): string | null {
    if (this.key === null) return null;
    return now - this.since >= this.delayMs ? this.key : null;
  }

  get cursor(): Point {
    return { x: this.x, y: this.y };
  }
}
