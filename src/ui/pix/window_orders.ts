/**
 * Vehicle orders window (UI2 / UI-I4) — the ordered stop list a vehicle follows
 * (order_gui.cpp), now *interactive*: a row is selectable and the edit buttons
 * (Delete · Up · Down · Skip · the load-unload flag toggles) submit order-edit
 * commands. Pure presentation — the app formats the lines and supplies the edit
 * callbacks (which enqueue `order_*` commands); this window keeps the pix
 * no-sim-internals boundary (flags are passed as plain strings).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, inset, textBtn } from './widget';
import type { NWidgetPart } from './types';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';

/** UI-I2 cross-nav actions (e.g. the "Details" button linking to the details pane). */
export interface WindowAction {
  text: string;
  onClick: () => void;
}

/** UI-I4 order-edit callbacks — each enqueues an `order_*` command in the app. */
export interface OrderEditHooks {
  onDelete: (sel: number) => void;
  onMoveUp: (sel: number) => void;
  onMoveDown: (sel: number) => void;
  onSkip: (sel: number) => void;
  onToggle: (sel: number, flag: string) => void;
  /** UI-I4 cont: arm viewport insert-stop at `sel` (a station pick inserts here). */
  onInsertMode: (sel: number) => void;
  /** UI-I4 cont: insert an (unconditional-jump) conditional order at `sel`. */
  onInsertCond: (sel: number) => void;
}

const PANEL_ID = 800;
const ROW_H = 14;
const VISIBLE = 8;
const WIDTH = 280;

// Edit-button widget ids (kept clear of the 1..N cross-nav action ids).
const B_DELETE = 20;
const B_UP = 21;
const B_DOWN = 22;
const B_SKIP = 23;
const B_INSERT = 28;
const B_COND = 29;
const FLAG_BTNS: { id: number; text: string; flag: string }[] = [
  { id: 24, text: str('STR_FULL'), flag: 'fullLoad' },
  { id: 25, text: str('STR_NOLOAD'), flag: 'noLoad' },
  { id: 26, text: str('STR_NOUNLD'), flag: 'noUnload' },
  { id: 27, text: str('STR_XFER'), flag: 'transfer' },
];

export function openOrders(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: WindowAction[] = [],
  edit?: OrderEditHooks,
): PixWindow {
  let rows = provider();
  let sel = 0;
  let pos = 0;

  const build = (): NWidgetPart => {
    const children: NWidgetPart[] = [label(str('STR_VEHICLE_ORDERS'), { minWidth: WIDTH, minHeight: 16 })];
    if (actions.length > 0) {
      children.push(
        hbox(
          actions.map((a, i) => textBtn(i + 1, a.text, { minWidth: 80, minHeight: 18 })),
          { space: 2 },
        ),
      );
    }
    children.push(inset('', { id: PANEL_ID, minWidth: WIDTH, minHeight: VISIBLE * ROW_H }));
    if (edit) {
      const eb = (id: number, t: string): NWidgetPart => textBtn(id, t, { minWidth: 62, minHeight: 18 });
      children.push(
        hbox([eb(B_INSERT, 'Insert'), eb(B_COND, 'Cond'), eb(B_DELETE, 'Delete'), eb(B_SKIP, 'Skip')], { space: 2 }),
        hbox([eb(B_UP, 'Up'), eb(B_DOWN, 'Down')], { space: 2 }),
        hbox(FLAG_BTNS.map((f) => eb(f.id, f.text)), { space: 2 }),
      );
    }
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const win = new PixWindow(build(), { title, x: 180, y: 70 });
  win.refresh = (): void => {
    rows = provider();
    if (sel >= rows.length) sel = Math.max(0, rows.length - 1);
    pos = S.clampScroll(pos, rows.length, VISIBLE);
  };

  actions.forEach((a, i) => win.onClick(i + 1, a.onClick));

  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, VISIBLE);
  };
  win.onClickAt(PANEL_ID, (_lx, ly): void => {
    const row = S.rowFromY(ly, 0, ROW_H, pos, rows.length);
    if (row !== null) sel = row;
  });

  if (edit) {
    win.onClick(B_DELETE, () => edit.onDelete(sel));
    win.onClick(B_UP, () => edit.onMoveUp(sel));
    win.onClick(B_DOWN, () => edit.onMoveDown(sel));
    win.onClick(B_SKIP, () => edit.onSkip(sel));
    win.onClick(B_INSERT, () => edit.onInsertMode(sel));
    win.onClick(B_COND, () => edit.onInsertCond(sel));
    for (const f of FLAG_BTNS) win.onClick(f.id, () => edit.onToggle(sel, f.flag));
  }

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (!panel) return;
    if (rows.length === 0) {
      drawText(ctx, panel.x, panel.y, panel.w, ROW_H, '(no orders)', 'left', '#8fa4ba');
      return;
    }
    const [start, end] = S.visibleRange(pos, VISIBLE, rows.length);
    ctx.save();
    ctx.beginPath();
    ctx.rect(panel.x, panel.y, panel.w, panel.h);
    ctx.clip();
    for (let i = start; i < end; i++) {
      const ry = panel.y + (i - start) * ROW_H;
      if (i === sel) drawBevel(ctx, panel.x, ry, panel.w, ROW_H, 'lowered', '#33507a');
      drawText(ctx, panel.x, ry, panel.w, ROW_H, rows[i]!, 'left');
    }
    ctx.restore();
  };

  mgr.add(win);
  return win;
}
