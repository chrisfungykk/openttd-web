/**
 * Scrollable list window (UI-I3) — a fixed-height matrix panel + a functional
 * vertical scrollbar over a provider's rows, mirroring OTTD's list windows
 * (a WWT_MATRIX body + NWID_VSCROLLBAR). The panel shows `visibleRows` rows;
 * the wheel + thumb drag move the view; a row click reports the item index.
 * Scroll maths live in `scroll.ts`; the provider keeps it live (UI-I1).
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, inset, scrollbar, textBtn } from './widget';
import type { NWidgetPart } from './types';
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
 */
export interface ListControl {
  text: () => string;
  onClick: () => void;
  width?: number;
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
}

export function openListWindow(
  mgr: PixWindowManager,
  provider: () => string[],
  opts: ListWindowOpts,
): PixWindow {
  const rowH = opts.rowH ?? 14;
  const cap = opts.visibleRows ?? 10;
  const width = opts.width ?? 300;
  const panelH = cap * rowH;
  let rows = provider();
  let pos = 0;

  const controls = opts.controls ?? [];
  const build = (): NWidgetPart => {
    const children: NWidgetPart[] = [label(opts.title, { minWidth: width, minHeight: 16 })];
    // pU: the sort/group/filter header row (vehicle_gui.cpp WID_VL_* controls).
    if (controls.length > 0) {
      children.push(
        hbox(
          controls.map((c, i) =>
            textBtn(CONTROL_ID + i, c.text(), { minWidth: c.width ?? 84, minHeight: 16 })),
          { space: 2 },
        ),
      );
    }
    children.push(
      hbox(
        [
          inset('', { id: PANEL_ID, minWidth: width, minHeight: panelH }),
          scrollbar(SCROLL_ID, { minHeight: panelH }),
        ],
        { space: 2 },
      ),
    );
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const win = new PixWindow(build(), { title: opts.title, x: opts.x ?? 150, y: opts.y ?? 90 });

  // UI-I1 live refresh: re-read rows, re-clamp the scroll. With controls the
  // layout is rebuilt too, so a button's label tracks the current selection.
  win.refresh = (): void => {
    rows = provider();
    pos = S.clampScroll(pos, rows.length, cap);
    if (controls.length > 0) win.applyContent(build(), win.postDraw);
  };

  controls.forEach((c, i) => win.onClick(CONTROL_ID + i, () => {
    c.onClick();
    win.refresh?.();
  }));

  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, cap);
  };

  // Thumb drag: local Y within the scrollbar track → top position.
  win.onDrag(SCROLL_ID, (localY): void => {
    pos = S.posFromThumbY(localY, rows.length, cap, panelH);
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
        const [start, end] = S.visibleRange(pos, cap, rows.length);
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
      const t = S.thumbMetrics(rows.length, cap, pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  mgr.add(win);
  return win;
}
