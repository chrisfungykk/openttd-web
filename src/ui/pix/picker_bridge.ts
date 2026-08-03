/**
 * Bridge-type list window (U3, spec 49 §3) — `WID_BBS_*`.
 *
 * A scrollable list of the bridge types buildable over the current span, a sort
 * criteria pulldown and an ascending/descending toggle (bridge_gui.cpp:262-300).
 * Clicking a row selects that type for the bridge tool.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, textBtn, dropdown, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  bridgeRow, BRIDGE_SORTS, BRIDGE_SORT_LABELS,
  type BridgeCandidate, type BridgeSort,
} from '../pickers/bridge_picker';

const ORDER_ID = 700;
const CRITERIA_ID = 701;
const PANEL_ID = 702;
const SCROLL_ID = 703;

const ROW_H = 14;
const WIDTH = 320;
const VISIBLE = 8;

export interface BridgePickerHooks {
  /** The currently buildable candidates, re-read on every refresh. */
  candidates: (sort: BridgeSort, descending: boolean) => BridgeCandidate[];
  /** A type was chosen — arm the bridge tool with it. */
  onSelect: (index: number) => void;
}

export function openBridgePicker(
  mgr: PixWindowManager,
  hooks: BridgePickerHooks,
): PixWindow {
  let sort: BridgeSort = 'index';
  let descending = false;
  let rows = hooks.candidates(sort, descending);
  let pos = 0;

  const panelH = VISIBLE * ROW_H;
  const capacity = (): number => {
    const p = win.widgetRect(PANEL_ID);
    return p ? Math.max(1, Math.floor(p.h / ROW_H)) : VISIBLE;
  };

  const build = () =>
    vbox(
      [
        spacer({ minWidth: WIDTH, minHeight: 0 }),
        hbox(
          [
            textBtn(ORDER_ID, descending ? '▼' : '▲', { minWidth: 22, minHeight: 16 }),
            dropdown(CRITERIA_ID, BRIDGE_SORT_LABELS[sort], { minWidth: 140, minHeight: 16 }),
          ],
          { space: 2 },
        ),
        hbox(
          [
            inset('', { id: PANEL_ID, minWidth: WIDTH, minHeight: panelH, fill: { x: 1, y: 1 } }),
            scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: str('STR_SELECT_BRIDGE'),
    persistKey: 'bridgepicker',
    resizable: true,
  });

  win.setTooltip(ORDER_ID, str('STR_SORT_ORDER_TOOLTIP'));
  win.setTooltip(CRITERIA_ID, str('STR_SORT_BY'));
  win.setTooltip(PANEL_ID, str('STR_CLICK_A_BRIDGE_TYPE_TO_BUILD'));

  win.refresh = (): void => {
    rows = hooks.candidates(sort, descending);
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onResize = (): void => {
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, capacity());
  };
  win.onDrag(SCROLL_ID, (localY): void => {
    const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
    pos = S.posFromThumbY(localY, rows.length, capacity(), track);
  });
  win.onClick(ORDER_ID, () => {
    descending = !descending;
    win.applyContent(build(), win.postDraw);
    win.refresh?.();
  });
  win.onDropdown(CRITERIA_ID, () => ({
    items: BRIDGE_SORTS.map((s) => ({ label: BRIDGE_SORT_LABELS[s], value: s })),
    selected: BRIDGE_SORTS.indexOf(sort),
    onSelect: (value) => {
      sort = value as BridgeSort;
      win.applyContent(build(), win.postDraw);
      win.refresh?.();
    },
  }));
  win.onClickAt(PANEL_ID, (_lx, ly): void => {
    const item = S.rowFromY(ly, 0, ROW_H, pos, rows.length);
    if (item === null) return;
    hooks.onSelect(rows[item]!.index);
    win.close();
  });

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (panel) {
      if (rows.length === 0) {
        drawText(ctx, panel.x, panel.y, panel.w, ROW_H, '(no bridge fits this span)', 'left', '#8fa4ba');
      } else {
        const [start, end] = S.visibleRange(pos, capacity(), rows.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(panel.x, panel.y, panel.w, panel.h);
        ctx.clip();
        for (let i = start; i < end; i++) {
          drawText(
            ctx, panel.x + 2, panel.y + (i - start) * ROW_H, panel.w - 4, ROW_H,
            bridgeRow(rows[i]!), 'left',
          );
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
