/**
 * Scrollable list window (UI-I3) — a fixed-height matrix panel + a functional
 * vertical scrollbar over a provider's rows, mirroring OTTD's list windows
 * (a WWT_MATRIX body + NWID_VSCROLLBAR). The panel shows `visibleRows` rows;
 * the wheel + thumb drag move the view; a row click reports the item index.
 * Scroll maths live in `scroll.ts`; the provider keeps it live (UI-I1).
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, textBtn, dropdown, spacer } from './widget';
import type { NWidgetPart } from './types';
import type { DropdownItem } from './dropdown';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';

const PANEL_ID = 800;
const SCROLL_ID = 801;
/** pU: base id for the header control buttons. */
const CONTROL_ID = 810;

/**
 * A control button above the list body (pU) — the vehicle-list header row
 * (`WID_VL_SORT_ORDER` / `SORT_BY_PULLDOWN` / `GROUP_BY_PULLDOWN` /
 * `FILTER_BY_CARGO`, vehicle_gui.cpp). `text` is re-read on every refresh so a
 * button can show the current selection.
 *
 * U1: a control with `items` opens a dropdown popup (spec 47 §4) — that is what
 * the `_PULLDOWN` widgets are upstream. `onClick` remains for the plain toggle
 * buttons (the sort-order arrow is a button upstream too).
 */
export interface ListControl {
  text: () => string;
  onClick?: () => void;
  width?: number;
  /** Dropdown options; when present the button opens a popup. */
  items?: () => DropdownItem[];
  /** Index of the current selection within `items()`, or -1. */
  selected?: () => number;
  onSelect?: (value: number | string, index: number) => void;
  /** Hover text (spec 47 §5). */
  tooltip?: string;
}

export interface ListWindowOpts {
  title: string;
  width?: number;
  rowH?: number;
  visibleRows?: number;
  x?: number;
  y?: number;
  onRowClick?: (itemIndex: number) => void;
  /** pU: sort/group/filter buttons rendered as a header row. */
  controls?: ListControl[];
  /** U1: geometry persistence key (spec 47 §3). */
  persistKey?: string;
}

export function openListWindow(
  mgr: PixWindowManager,
  provider: () => string[],
  opts: ListWindowOpts,
): PixWindow {
  const rowH = opts.rowH ?? 14;
  const minCap = opts.visibleRows ?? 10;
  const width = opts.width ?? 300;
  const panelH = minCap * rowH;
  let rows = provider();
  let pos = 0;
  /**
   * U1: the visible row count follows the resized panel rather than the authored
   * `visibleRows` — upstream's list windows recompute their scrollbar capacity
   * in OnResize (`SetCapacityFromWidget`).
   */
  const capacity = (): number => {
    const panel = win.widgetRect(PANEL_ID);
    return panel ? Math.max(1, Math.floor(panel.h / rowH)) : minCap;
  };

  const controls = opts.controls ?? [];
  const build = (): NWidgetPart => {
    // U1: the caption bar carries the title now, so the body no longer repeats
    // it — a plain spacer keeps the authored minimum width.
    const children: NWidgetPart[] = [spacer({ minWidth: width, minHeight: 0 })];
    // pU: the sort/group/filter header row (vehicle_gui.cpp WID_VL_* controls).
    if (controls.length > 0) {
      children.push(
        hbox(
          controls.map((c, i) => {
            const o = { minWidth: c.width ?? 84, minHeight: 16 };
            // U1: pulldown controls render as the dropdown widget type.
            return c.items
              ? dropdown(CONTROL_ID + i, c.text(), o)
              : textBtn(CONTROL_ID + i, c.text(), o);
          }),
          { space: 2 },
        ),
      );
    }
    children.push(
      hbox(
        [
          // fill on both axes so a window resize grows the body, not the margins.
          inset('', { id: PANEL_ID, minWidth: width, minHeight: panelH, fill: { x: 1, y: 1 } }),
          scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
        ],
        { space: 2, fill: { x: 1, y: 1 } },
      ),
    );
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const winOpts: ConstructorParameters<typeof PixWindow>[1] = {
    title: opts.title,
    // U1: list windows resize — upstream's list windows all carry a resize box.
    resizable: true,
  };
  if (opts.x !== undefined) winOpts.x = opts.x;
  if (opts.y !== undefined) winOpts.y = opts.y;
  if (opts.persistKey !== undefined) winOpts.persistKey = opts.persistKey;
  const win = new PixWindow(build(), winOpts);

  // UI-I1 live refresh: re-read rows, re-clamp the scroll. With controls the
  // layout is rebuilt too, so a button's label tracks the current selection.
  win.refresh = (): void => {
    rows = provider();
    pos = S.clampScroll(pos, rows.length, capacity());
    if (controls.length > 0) {
      win.applyContent(build(), win.postDraw);
      wireControls();
    }
  };
  // A resize changes the row capacity, so the scroll position may need clamping.
  win.onResize = (): void => {
    pos = S.clampScroll(pos, rows.length, capacity());
  };

  // Control handlers are re-registered after each content rebuild (applyContent
  // keeps the handler maps, but re-registering keeps the closures in one place).
  function wireControls(): void {
    controls.forEach((c, i) => {
      const id = CONTROL_ID + i;
      if (c.tooltip) win.setTooltip(id, c.tooltip);
      if (c.items) {
        win.onDropdown(id, () => ({
          items: c.items!(),
          selected: c.selected?.() ?? -1,
          onSelect: (v, idx) => c.onSelect?.(v, idx),
        }));
      } else if (c.onClick) {
        win.onClick(id, () => {
          c.onClick!();
          win.refresh?.();
        });
      }
    });
  }
  wireControls();

  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, capacity());
  };

  // Thumb drag: local Y within the scrollbar track → top position.
  win.onDrag(SCROLL_ID, (localY): void => {
    const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
    pos = S.posFromThumbY(localY, rows.length, capacity(), track);
  });

  // Row click: resolve the visible row to an item index and report it.
  win.onClickAt(PANEL_ID, (_lx, ly): void => {
    const item = S.rowFromY(ly, 0, rowH, pos, rows.length);
    if (item !== null) opts.onRowClick?.(item);
  });

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (panel) {
      if (rows.length === 0) {
        drawText(ctx, panel.x, panel.y, panel.w, rowH, '(none)', 'left', '#8fa4ba');
      } else {
        const [start, end] = S.visibleRange(pos, capacity(), rows.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(panel.x, panel.y, panel.w, panel.h);
        ctx.clip();
        for (let i = start; i < end; i++) {
          const ry = panel.y + (i - start) * rowH;
          drawText(ctx, panel.x, ry, panel.w, rowH, rows[i]!, 'left');
        }
        ctx.restore();
      }
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(rows.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  mgr.add(win);
  return win;
}
