/**
 * Vehicle orders window (UI2) — the ordered stop list a vehicle follows
 * (order_gui.cpp). Pure presentation: the app formats the order lines (via
 * `src/ui/order_format.ts`) and passes them as strings, honouring the pix
 * no-sim-internals boundary. Interactive add/remove/reorder is the follow-on.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';

export function openOrders(
  mgr: PixWindowManager,
  title: string,
  lines: string[],
): PixWindow {
  const body = (lines.length > 0 ? lines : ['(no orders)']).map((s) =>
    label(s, { minWidth: 280, minHeight: 14 }),
  );
  const root = vbox([label('Orders', { minWidth: 280, minHeight: 16 }), ...body], {
    space: 2,
    pad: [3, 3, 3, 3],
  });
  const win = new PixWindow(root, { title, x: 180, y: 70 });
  mgr.add(win);
  return win;
}
