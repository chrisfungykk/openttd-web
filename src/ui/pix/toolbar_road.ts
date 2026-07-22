/**
 * Road/tram construction toolbar (pixel engine, U2d). Drives existing single-
 * tile road commands via the tool FSM. Spec docs/spec/31-build-tools.md §5.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface RoadToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
}

const tb = (id: number, text: string, w = 44) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });
const row = (kids: ReturnType<typeof tb>[]) => hbox(kids, { space: 2 });

export function openRoadToolbar(
  mgr: PixWindowManager,
  hooks: RoadToolbarHooks,
): PixWindow {
  let stopDir = 0;
  const root = vbox(
    [
      label('Road / tram', { minWidth: 190, minHeight: 14 }),
      row([tb(1, 'Road'), tb(2, 'Tram'), tb(3, 'Remove')]),
      label('Depot orientation', { minHeight: 14 }),
      row([tb(10, 'NE', 40), tb(11, 'SE', 40), tb(12, 'SW', 40), tb(13, 'NW', 40)]),
      label('Stops', { minHeight: 14 }),
      row([tb(20, 'Bus'), tb(21, 'Truck'), tb(22, 'Dir ↻')]),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Road Construction', x: 20, y: 150 });
  win.onClick(1, () => hooks.setTool('road'));
  win.onClick(2, () => hooks.setTool('tram'));
  win.onClick(3, () => hooks.setTool('road_remove'));
  win.onClick(10, () => hooks.setTool('road_depot', { dir: 0 }));
  win.onClick(11, () => hooks.setTool('road_depot', { dir: 1 }));
  win.onClick(12, () => hooks.setTool('road_depot', { dir: 2 }));
  win.onClick(13, () => hooks.setTool('road_depot', { dir: 3 }));
  win.onClick(20, () => hooks.setTool('bay_stop', { truck: 0, dir: stopDir }));
  win.onClick(21, () => hooks.setTool('bay_stop', { truck: 1, dir: stopDir }));
  win.onClick(22, () => {
    stopDir = (stopDir + 1) & 3;
  });
  mgr.add(win);
  return win;
}
