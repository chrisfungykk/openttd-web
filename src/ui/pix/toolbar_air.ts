/**
 * Airport toolbar (pixel engine, B7). Pick an airport layout type, then place
 * it; open the hangar list. Type labels are presentation-only (kept in sync with
 * src/sim/data/airports.ts AIRPORT_SPECS order).
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface AirToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  openHangar?: () => void;
}

// Order + ids must match AIRPORT_SPECS in the sim.
const AIRPORT_TYPES = [
  'Small', 'City', 'Metropolitan', 'International', 'Commuter', 'Heliport', 'Helidepot',
];

export function openAirToolbar(mgr: PixWindowManager, hooks: AirToolbarHooks): PixWindow {
  const btns = AIRPORT_TYPES.map((name, i) =>
    textBtn(i + 1, name, { minWidth: 100, minHeight: 18 }),
  );
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) {
    rows.push(hbox(btns.slice(i, i + 2), { space: 2 }));
  }
  const root = vbox(
    [
      label('Airport type', { minWidth: 206, minHeight: 16 }),
      ...rows,
      hbox([textBtn(100, 'Hangar list', { minWidth: 206, minHeight: 18 })], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Airports', x: 20, y: 150 });
  AIRPORT_TYPES.forEach((_name, i) =>
    win.onClick(i + 1, () => hooks.setTool('airport', { type: i })),
  );
  win.onClick(100, () => hooks.openHangar?.());
  mgr.add(win);
  return win;
}
