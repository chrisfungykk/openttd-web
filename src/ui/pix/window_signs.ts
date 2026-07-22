/**
 * Sign list window (B6) — lists the placed signs. Snapshot at open time.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { Simulation } from '../../sim';

export function openSignList(mgr: PixWindowManager, sim: Simulation): PixWindow {
  const signs = sim.state.signs.list();
  const rows =
    signs.length > 0
      ? signs.map((s) => label(`#${s.id}  ${s.text}  (${s.tile})`, { minWidth: 240, minHeight: 14 }))
      : [label('(no signs placed)', { minWidth: 240, minHeight: 14 })];
  const root = vbox(
    [label('Signs', { minWidth: 240, minHeight: 16 }), ...rows],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Sign List', x: 120, y: 120 });
  mgr.add(win);
  return win;
}
