/**
 * Rail construction toolbar (pixel engine, U2c). Track pieces + remove, depot
 * orientation, signal selector (block/path + one-way), station presets + axis,
 * bridge/tunnel — each activates a tool on the tool-state machine driving the
 * existing single-tile rail commands. Spec docs/spec/31-build-tools.md §5.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface RailToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
}

const tb = (id: number, text: string, w = 32) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });
const row = (kids: ReturnType<typeof tb>[]) => hbox(kids, { space: 2 });

export function openRailToolbar(
  mgr: PixWindowManager,
  hooks: RailToolbarHooks,
): PixWindow {
  // Toggle state carried by the toolbar (mirrors upstream picker toggles).
  let oneway = 0;
  let stationAxis = 0;

  const root = vbox(
    [
      label('Track pieces', { minWidth: 210, minHeight: 14 }),
      row([tb(1, '╱'), tb(2, '╲'), tb(3, '─'), tb(4, '│'), tb(5, 'NS'), tb(6, 'EW')]),
      row([tb(7, 'Remove', 66), tb(8, 'Auto', 66)]),
      label('Depot orientation', { minHeight: 14 }),
      row([tb(10, 'NE'), tb(11, 'SE'), tb(12, 'SW'), tb(13, 'NW')]),
      label('Signals', { minHeight: 14 }),
      row([tb(20, 'Block', 50), tb(21, 'Path', 50), tb(22, '1-way', 50)]),
      label('Station', { minHeight: 14 }),
      row([tb(30, '1×1'), tb(31, '1×3'), tb(32, '2×4'), tb(33, 'Axis'), tb(34, 'Waypt')]),
      label('Bridge / Tunnel', { minHeight: 14 }),
      row([tb(40, 'Bridge', 66), tb(41, 'Tunnel', 66)]),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );

  const win = new PixWindow(root, { title: 'Rail Construction', x: 20, y: 150 });

  // Track pieces map to Track enum 0..5 (X, Y, upper, lower, left, right).
  for (let i = 0; i < 6; i++) win.onClick(i + 1, () => hooks.setTool('rail', { track: i }));
  win.onClick(7, () => hooks.setTool('rail_remove', { track: 0 }));
  win.onClick(8, () => hooks.setTool('rail', { track: 0 })); // autorail placeholder → straight

  win.onClick(10, () => hooks.setTool('rail_depot', { dir: 0 }));
  win.onClick(11, () => hooks.setTool('rail_depot', { dir: 1 }));
  win.onClick(12, () => hooks.setTool('rail_depot', { dir: 2 }));
  win.onClick(13, () => hooks.setTool('rail_depot', { dir: 3 }));

  win.onClick(20, () => hooks.setTool('signal', { sigtype: 0, oneway, track: 0 }));
  win.onClick(21, () => hooks.setTool('signal', { sigtype: 1, oneway, track: 0 }));
  win.onClick(22, () => {
    oneway = oneway ? 0 : 1;
  });

  win.onClick(30, () => hooks.setTool('station', { axis: stationAxis, platforms: 1, length: 1 }));
  win.onClick(31, () => hooks.setTool('station', { axis: stationAxis, platforms: 1, length: 3 }));
  win.onClick(32, () => hooks.setTool('station', { axis: stationAxis, platforms: 2, length: 4 }));
  win.onClick(33, () => {
    stationAxis = stationAxis ? 0 : 1;
  });
  win.onClick(34, () => hooks.setTool('rail_waypoint', { axis: stationAxis }));

  win.onClick(40, () => hooks.setTool('bridge'));
  win.onClick(41, () => hooks.setTool('tunnel'));

  mgr.add(win);
  return win;
}
