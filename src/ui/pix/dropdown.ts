/**
 * Dropdown popup (U1). The `dropdown` widget type has rendered since U2a but
 * never opened a list; this is the popup itself.
 *
 * Upstream's dropdown is a separate window (WC_DROPDOWN_MENU, dropdown.cpp:60-70)
 * parented to the opener and closed on selection or focus loss (:141-146). Ours
 * is owned by PixWindowManager and drawn after every window, which gives the
 * same z-order without a parent-pointer graph.
 *
 * Ported maths (dropdown.cpp):
 *   GetDropDownListDimension  :379-390
 *   FitAvailableHeight        :155-163
 *   UpdateSizeAndPosition     :170-215
 *   GetDropDownItem           :233-250
 * Spec docs/spec/47-window-system.md §4.
 */

import { drawBevel, drawText } from './draw';
import * as S from './scroll';
import type { Rect, Screen } from './placement';

/** WidgetDimensions::unscaled.dropdownlist = {l:1, t:2, r:1, b:2}. */
export const DD_LIST = { h: 2, v: 4 } as const;
/** WidgetDimensions::unscaled.dropdowntext = {l:2, t:1, r:2, b:1}. */
export const DD_TEXT = { h: 4, v: 2 } as const;
/** Row height — ≥ upstream WD_DROPDOWN_HEIGHT (12, window_gui.h:88). */
export const DD_ROW_H = 14;
/** Vertical scrollbar allowance (matches widget.ts `scrollbar` minWidth). */
export const DD_SCROLLBAR_W = 12;

export interface DropdownItem {
  label: string;
  /** Result handed to onSelect. */
  value: number | string;
  /** Rendered but not selectable (upstream's disabled_mask). */
  disabled?: boolean;
}

export interface Dimension {
  w: number;
  h: number;
}

/** Approximate text width for the pix font (12px IBM Plex Mono, ~7.22px/char). */
export const measureText = (s: string): number => Math.ceil(s.length * 7.22);

/**
 * Size the raw list — GetDropDownListDimension (dropdown.cpp:379-390):
 * height is the sum of item heights, width the widest item plus the
 * dropdowntext padding.
 */
export function listDimension(
  items: readonly DropdownItem[],
  rowH = DD_ROW_H,
  measure: (s: string) => number = measureText,
): Dimension {
  let w = 0;
  for (const it of items) w = Math.max(w, measure(it.label));
  return { w: w + DD_TEXT.h, h: items.length * rowH };
}

/**
 * Crop a desired size to the available height, rounding down to whole rows
 * (FitAvailableHeight, dropdown.cpp:155-163). When cropping happens a scrollbar
 * appears, so the width drops the scrollbar allowance back off — never below the
 * raw list width.
 */
export function fitAvailableHeight(
  desired: Dimension,
  list: Dimension,
  count: number,
  available: number,
): Dimension {
  if (desired.h < available) return desired;
  const avgH = Math.floor(list.h / Math.max(1, count));
  const rows = Math.max(Math.floor((available - DD_LIST.v) / Math.max(1, avgH)), 1);
  return {
    w: Math.max(list.w, desired.w - DD_SCROLLBAR_W),
    h: rows * avgH + DD_LIST.v,
  };
}

export interface DropdownPlacement extends Rect {
  /** True when the list did not fit and a scrollbar is shown (dropdown.cpp:207). */
  scrolls: boolean;
  /** True when the popup was flipped above its button. */
  above: boolean;
  /** Rows that fit in the popup body. */
  capacity: number;
}

/**
 * Position + size the popup against its button (UpdateSizeAndPosition,
 * dropdown.cpp:170-215). Prefers below the button; flips above only when the
 * list does not fit below *and* there is more room above.
 */
export function placeDropdown(
  button: Rect,
  items: readonly DropdownItem[],
  scr: Screen,
  rowH = DD_ROW_H,
  measure: (s: string) => number = measureText,
): DropdownPlacement {
  const list = listDimension(items, rowH, measure);
  let widget: Dimension = {
    w: Math.max(list.w + DD_LIST.h, button.w),
    h: list.h + DD_LIST.v,
  };

  const buttonBottom = button.y + button.h;
  const availBelow = Math.max(scr.statusY - buttonBottom - 1, 0);
  const availAbove = Math.max(button.y - 1 - scr.toolbarY, 0);

  let y: number;
  let above = false;
  if (widget.h > availBelow && availAbove > availBelow) {
    widget = fitAvailableHeight(widget, list, items.length, availAbove);
    y = button.y - widget.h;
    above = true;
  } else {
    widget = fitAvailableHeight(widget, list, items.length, availBelow);
    y = buttonBottom + 1;
  }

  const scrolls = list.h > widget.h;
  // Keep the popup on-screen horizontally (upstream leans on the button already
  // being on-screen; our buttons can sit near the right edge).
  const x = Math.max(0, Math.min(button.x, scr.width - widget.w));
  const capacity = Math.max(1, Math.floor((widget.h - DD_LIST.v) / rowH));
  return { x, y, w: widget.w, h: widget.h, scrolls, above, capacity };
}

/**
 * Item index under a point inside the popup, or null (GetDropDownItem,
 * dropdown.cpp:233-250). The item area is the popup shrunk by dropdownlist
 * padding; rows are uniform, so the walk is a divide. Disabled items and points
 * past the end resolve to null.
 */
export function dropdownItemAt(
  localY: number,
  scrollPos: number,
  items: readonly DropdownItem[],
  rowH = DD_ROW_H,
): number | null {
  const top = DD_LIST.v / 2;
  const rel = localY - top;
  if (rel < 0) return null;
  const idx = Math.floor(rel / rowH) + scrollPos;
  if (idx < 0 || idx >= items.length) return null;
  if (items[idx]?.disabled) return null;
  return idx;
}

/** An open popup: placement + interaction state, drawn by PixWindowManager. */
export class PixDropdown {
  readonly rect: DropdownPlacement;
  pos = 0;
  hover: number | null = null;

  constructor(
    button: Rect,
    readonly items: readonly DropdownItem[],
    scr: Screen,
    readonly selected: number,
    readonly onSelect: (value: number | string, index: number) => void,
    readonly rowH = DD_ROW_H,
  ) {
    this.rect = placeDropdown(button, items, scr, rowH);
    // Placed above and scrolling: start at the bottom (dropdown.cpp:214).
    if (this.rect.above && this.rect.scrolls) {
      this.pos = S.maxScroll(items.length, this.rect.capacity);
    } else if (selected >= 0) {
      this.pos = S.clampScroll(
        selected - (this.rect.capacity >> 1),
        items.length,
        this.rect.capacity,
      );
    }
  }

  contains(px: number, py: number): boolean {
    const r = this.rect;
    return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  }

  itemAt(px: number, py: number): number | null {
    if (!this.contains(px, py)) return null;
    return dropdownItemAt(py - this.rect.y, this.pos, this.items, this.rowH);
  }

  wheel(deltaY: number): void {
    this.pos = S.scrollByRows(
      this.pos,
      S.wheelDeltaToRows(deltaY),
      this.items.length,
      this.rect.capacity,
    );
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const r = this.rect;
    drawBevel(ctx, r.x, r.y, r.w, r.h, 'raised', '#2b3a4c');
    const bodyX = r.x + DD_LIST.h / 2;
    const bodyY = r.y + DD_LIST.v / 2;
    const bodyW = r.w - DD_LIST.h - (r.scrolls ? DD_SCROLLBAR_W : 0);
    const [start, end] = S.visibleRange(this.pos, this.rect.capacity, this.items.length);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    ctx.clip();
    for (let i = start; i < end; i++) {
      const it = this.items[i]!;
      const ry = bodyY + (i - start) * this.rowH;
      if (i === this.selected) {
        ctx.fillStyle = '#3d5f8a';
        ctx.fillRect(bodyX, ry, bodyW, this.rowH);
      } else if (i === this.hover) {
        ctx.fillStyle = '#35485e';
        ctx.fillRect(bodyX, ry, bodyW, this.rowH);
      }
      const colour = it.disabled ? '#6b7d90' : '#e8eef5';
      drawText(ctx, bodyX, ry, bodyW, this.rowH, it.label, 'left', colour, DD_TEXT.h / 2);
    }
    ctx.restore();
    if (r.scrolls) {
      const sx = r.x + r.w - DD_SCROLLBAR_W - 1;
      const sy = r.y + DD_LIST.v / 2;
      const sh = r.h - DD_LIST.v;
      drawBevel(ctx, sx, sy, DD_SCROLLBAR_W, sh, 'inset', '#141a22');
      const t = S.thumbMetrics(this.items.length, this.rect.capacity, this.pos, sh);
      drawBevel(ctx, sx, sy + t.y, DD_SCROLLBAR_W, t.h, 'raised', '#3a4a5c');
    }
  }
}
