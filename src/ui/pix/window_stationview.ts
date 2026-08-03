/**
 * Station view window (UI3) — waiting cargo + rating per cargo type, mirroring
 * OTTD's station view (station_gui.cpp). Pure presentation: the app computes the
 * per-cargo rows (keeping this pix window sim-free).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';
import type { WindowAction } from './window_orders';

export function openStationView(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: WindowAction[] = [],
): PixWindow {
  const build = (): NWidgetPart => {
    const rows = provider();
    const body = (rows.length > 0 ? rows : ['(no cargo waiting)']).map(
      (s) => label(s, { minWidth: 240, minHeight: 14 }),
    );
    const children: NWidgetPart[] = [label(title, { minWidth: 240, minHeight: 16 })];
    // pU (GAP_SCREENS row 1): the WID_SV_CATCHMENT toggle lives in this row.
    if (actions.length > 0) {
      children.push(
        hbox(actions.map((a, i) => textBtn(i + 1, a.text, { minWidth: 96, minHeight: 18 })), { space: 2 }),
      );
    }
    children.push(...body);
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };
  const win = new PixWindow(build(), { title: str('STR_STATION'), x: 180, y: 120 });
  win.refresh = (): void => win.applyContent(build());
  actions.forEach((a, i) => win.onClick(i + 1, a.onClick));
  mgr.add(win);
  return win;
}
