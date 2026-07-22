/**
 * Station view window (UI3) — waiting cargo + rating per cargo type, mirroring
 * OTTD's station view (station_gui.cpp). Pure presentation: the app computes the
 * per-cargo rows (keeping this pix window sim-free).
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';

export function openStationView(mgr: PixWindowManager, title: string, rows: string[]): PixWindow {
  const body = (rows.length > 0 ? rows : ['(no cargo waiting)']).map(
    (s) => label(s, { minWidth: 240, minHeight: 14 }),
  );
  const root = vbox(
    [label(title, { minWidth: 240, minHeight: 16 }), ...body],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Station', x: 180, y: 120 });
  mgr.add(win);
  return win;
}
