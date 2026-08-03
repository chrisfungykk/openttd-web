/**
 * Station view window (UI3) — waiting cargo + rating per cargo type, mirroring
 * OTTD's station view (station_gui.cpp). Pure presentation: the app computes the
 * per-cargo rows (keeping this pix window sim-free).
 *
 * R7 (spec 106 §6) adds the second button row: the four per-vehicle-type list
 * buttons (`WID_SV_TRAINS`/`ROADVEHS`/`SHIPS`/`PLANES`) alongside the existing
 * catchment toggle. The `WID_SV_ACCEPTS_RATINGS` flip is a caller concern — it
 * changes what `provider` returns, not how this window draws.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';
import type { WindowAction } from './window_orders';

/**
 * Buttons are laid out in rows of four, matching upstream's bottom button
 * strip. Ids run from 1 so a row index maps straight onto the action array.
 */
const PER_ROW = 4;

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
    // R7: so do the per-type list buttons, which is why it wraps now — six
    // buttons on one line would push the window past its 240px body.
    for (let i = 0; i < actions.length; i += PER_ROW) {
      const slice = actions.slice(i, i + PER_ROW);
      children.push(
        hbox(
          slice.map((a, j) => textBtn(i + j + 1, a.text, { minWidth: 58, minHeight: 18 })),
          { space: 2 },
        ),
      );
    }
    children.push(...body);
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };
  const win = new PixWindow(build(), { title: str('STR_STATION'), x: 180, y: 120 });
  const wire = (): void => actions.forEach((a, i) => win.onClick(i + 1, () => {
    a.onClick();
    win.refresh?.();
  }));
  win.refresh = (): void => {
    win.applyContent(build());
    // The accepts/ratings flip changes button *labels*, so the layout is rebuilt
    // on every refresh and the handlers go back on with it.
    wire();
  };
  wire();
  mgr.add(win);
  return win;
}
