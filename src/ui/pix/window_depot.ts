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
import { vbox, hbox, inset, textBtn, dropdown, spacer } from './widget';
import { drawText } from './draw';
import type { NWidgetPart } from './types';
import type { DropdownItem } from './dropdown';

const PANEL_ID = 840;
const BTN_ID = 850;
const ROW_H = 14;

/**
 * A depot action button; `enabled` is re-read on every refresh.
 * U1: an action carrying `items` renders as a dropdown pulldown instead
 * (spec 47 §4) — the sort/group selectors upstream are pulldowns, not cyclers.
 */
export interface DepotAction {
  text: string;
  enabled: () => boolean;
  onClick?: () => void;
  items?: () => DropdownItem[];
  selected?: () => number;
  onSelect?: (value: number | string, index: number) => void;
  tooltip?: string;
}

export function openDepotWindow(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: DepotAction[],
  onRowClick?: (row: number) => void,
  persistKey?: string,
): PixWindow {
  const width = 280;
  const visibleRows = 8;
  const panelH = visibleRows * ROW_H;
  let rows = provider();

  const build = (): NWidgetPart => {
    // U1: the caption bar carries the title; the body keeps only the width floor.
    const children: NWidgetPart[] = [spacer({ minWidth: width, minHeight: 0 })];
    // Buttons in two rows so the window stays narrow (upstream stacks them too).
    for (let i = 0; i < actions.length; i += 3) {
      const slice = actions.slice(i, i + 3);
      children.push(
        hbox(
          slice.map((a, j) => {
            // A disabled action is shown greyed by its label, matching the pix
            // window set's flat style (no disabled widget state yet).
            const text = a.enabled() ? a.text : `(${a.text})`;
            const o = { minWidth: 88, minHeight: 18 };
            return a.items
              ? dropdown(BTN_ID + i + j, text, o)
              : textBtn(BTN_ID + i + j, text, o);
          }),
          { space: 2 },
        ),
      );
    }
    // fill so a window resize grows the vehicle matrix, not the padding.
    children.push(inset('', { id: PANEL_ID, minWidth: width, minHeight: panelH, fill: { x: 1, y: 1 } }));
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const winOpts: ConstructorParameters<typeof PixWindow>[1] = { title, resizable: true };
  if (persistKey !== undefined) winOpts.persistKey = persistKey;
  const win = new PixWindow(build(), winOpts);

  const wireActions = (): void => {
    actions.forEach((a, i) => {
      const id = BTN_ID + i;
      if (a.tooltip) win.setTooltip(id, a.tooltip);
      if (a.items) {
        win.onDropdown(id, () => ({
          items: a.items!(),
          selected: a.selected?.() ?? -1,
          onSelect: (v, idx) => a.onSelect?.(v, idx),
        }));
      } else if (a.onClick) {
        win.onClick(id, () => {
          if (!a.enabled()) return; // a disabled button is inert, as upstream
          a.onClick!();
          win.refresh?.();
        });
      }
    });
  };

  win.refresh = (): void => {
    rows = provider();
    win.applyContent(build(), win.postDraw);
    wireActions();
  };
  wireActions();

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
    // A resized window shows as many rows as its matrix now fits.
    const fits = Math.max(1, Math.floor(panel.h / ROW_H));
    rows.slice(0, fits).forEach((text, i) => {
      drawText(ctx, panel.x, panel.y + i * ROW_H, panel.w, ROW_H, text, 'left');
    });
    ctx.restore();
  };

  mgr.add(win);
  return win;
}
