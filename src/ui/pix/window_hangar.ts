/**
 * Hangar / aircraft list window (B7) — lists aircraft grouped by their airport.
 * Snapshot at open time.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { Simulation } from '../../sim';

export function openHangarList(mgr: PixWindowManager, sim: Simulation): PixWindow {
  const planes = [...sim.state.waterAir.aircraft.values()];
  const rows =
    planes.length > 0
      ? planes.map((p) =>
          label(`#${p.id}  airport ${p.atStation}  (${p.state})`, { minWidth: 240, minHeight: 14 }),
        )
      : [label('(no aircraft)', { minWidth: 240, minHeight: 14 })];
  const root = vbox(
    [label('Aircraft / hangars', { minWidth: 240, minHeight: 16 }), ...rows],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Hangars', x: 130, y: 130 });
  mgr.add(win);
  return win;
}
