/**
 * Company stats / league window (UI4) — performance rating, company value, and
 * the current-quarter economy figures that the graph windows plot (operating
 * profit / income / delivered), mirroring OTTD's graph + league windows
 * (graph_gui.cpp). Pure presentation — the app computes the rows. The pix
 * line-chart widget (plotted curves) is the UI4 follow-on.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';

export function openCompanyStats(mgr: PixWindowManager, rows: string[]): PixWindow {
  const body = rows.map((s) => label(s, { minWidth: 260, minHeight: 14 }));
  const root = vbox(
    [label('Company League', { minWidth: 260, minHeight: 16 }), ...body],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Company', x: 210, y: 80 });
  mgr.add(win);
  return win;
}
