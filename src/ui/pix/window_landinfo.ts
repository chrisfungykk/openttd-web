/**
 * Land Info window (UI5) — a snapshot of one tile's data, mirroring OTTD's Land
 * Area Information window (misc_gui.cpp `ShowLandInfo`). Pure presentation: the
 * app layer computes the fact strings (keeping this pix window sim-free).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';

export function openLandInfo(mgr: PixWindowManager, rows: string[]): PixWindow {
  const body = rows.map((s) => label(s, { minWidth: 220, minHeight: 14 }));
  const root = vbox(
    [label(str('STR_LAND_AREA_INFORMATION'), { minWidth: 220, minHeight: 16 }), ...body],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_LAND_INFO'), x: 140, y: 140 });
  mgr.add(win);
  return win;
}
