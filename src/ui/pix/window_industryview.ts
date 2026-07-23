/**
 * Industry view window (UI3) — production + accepted cargo, mirroring OTTD's
 * industry view (industry_gui.cpp). Pure presentation: the app computes the rows.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';

export function openIndustryView(mgr: PixWindowManager, title: string, rows: string[]): PixWindow {
  const body = (rows.length > 0 ? rows : ['(no industries)']).map(
    (s) => label(s, { minWidth: 260, minHeight: 14 }),
  );
  const root = vbox(
    [label(title, { minWidth: 260, minHeight: 16 }), ...body],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Industry', x: 200, y: 110 });
  mgr.add(win);
  return win;
}
