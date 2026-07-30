/**
 * Depot window (pW) — OTTD's depot view (`depot_gui.cpp`, `WID_D_*`). A matrix
 * of the vehicles the depot holds plus the sell / sell-all / start-all /
 * stop-all / clone / rename actions.
 *
 * Pure presentation: the app supplies the row provider, the per-button enabled
 * state and the click handlers (which enqueue commands), so this window never
 * touches the sim. Spec: docs/spec/36-depot-infrastructure-refit.md §1.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, inset, textBtn } from './widget';
import { drawText } from './draw';
import type { NWidgetPart } from './types';

const PANEL_ID = 840;
const BTN_ID = 850;
const ROW_H = 14;

/** A depot action button; `enabled` is re-read on every refresh. */
export interface DepotAction {
  text: string;
  enabled: () => boolean;
  onClick: () => void;
}

export function openDepotWindow(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: DepotAction[],
  onRowClick?: (row: number) => void,
): PixWindow {
  const width = 280;
  const visibleRows = 8;
  const panelH = visibleRows * ROW_H;
  let rows = provider();

  const build = (): NWidgetPart => {
    const children: NWidgetPart[] = [label(title, { minWidth: width, minHeight: 16 })];
    // Buttons in two rows so the window stays narrow (upstream stacks them too).
    for (let i = 0; i < actions.length; i += 3) {
      const slice = actions.slice(i, i + 3);
      children.push(
        hbox(
          slice.map((a, j) => textBtn(
            BTN_ID + i + j,
            // A disabled action is shown greyed by its label, matching the pix
            // window set's flat style (no disabled widget state yet).
            a.enabled() ? a.text : `(${a.text})`,
            { minWidth: 88, minHeight: 18 },
          )),
          { space: 2 },
        ),
      );
    }
    children.push(inset('', { id: PANEL_ID, minWidth: width, minHeight: panelH }));
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const win = new PixWindow(build(), { title: 'Depot', x: 200, y: 130 });

  win.refresh = (): void => {
    rows = provider();
    win.applyContent(build(), win.postDraw);
  };

  actions.forEach((a, i) => win.onClick(BTN_ID + i, () => {
    if (!a.enabled()) return; // a disabled button is inert, as upstream
    a.onClick();
    win.refresh?.();
  }));

  win.onClickAt(PANEL_ID, (_lx, ly) => {
    const row = Math.floor(ly / ROW_H);
    if (row >= 0 && row < rows.length) onRowClick?.(row);
    win.refresh?.();
  });

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (!panel) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(panel.x, panel.y, panel.w, panel.h);
    ctx.clip();
    rows.slice(0, visibleRows).forEach((text, i) => {
      drawText(ctx, panel.x, panel.y + i * ROW_H, panel.w, ROW_H, text, 'left');
    });
    ctx.restore();
  };

  mgr.add(win);
  return win;
}
