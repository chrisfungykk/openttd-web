/**
 * Road/tram construction toolbar (pixel engine, U2d). Drives existing single-
 * tile road commands via the tool FSM. Spec docs/spec/31-build-tools.md §5.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface RoadToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  /** U3 (spec 49 §3-§4): the picker windows the inline buttons stood in for. */
  openDepotPicker?: () => void;
  openBridgePicker?: () => void;
}

const tb = (id: number, text: string, w = 44) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });
const row = (kids: ReturnType<typeof tb>[]) => hbox(kids, { space: 2 });

export function openRoadToolbar(
  mgr: PixWindowManager,
  hooks: RoadToolbarHooks,
): PixWindow {
  let stopDir = 0;
  let stopAxis = 0;
  let bridgeType = 0;
  const root = vbox(
    [
      label(str('STR_ROAD_TRAM'), { minWidth: 190, minHeight: 14 }),
      row([tb(1, 'Road'), tb(2, 'Tram'), tb(3, 'Remove')]),
      label(str('STR_DEPOT_ORIENTATION'), { minHeight: 14 }),
      row([tb(10, 'NE', 40), tb(11, 'SE', 40), tb(12, 'SW', 40), tb(13, 'NW', 40), tb(14, '⋯', 24)]),
      label(str('STR_BAY_STOPS'), { minHeight: 14 }),
      row([tb(20, 'Bus'), tb(21, 'Truck'), tb(22, 'Dir ↻')]),
      label(str('STR_DRIVETHROUGH'), { minHeight: 14 }),
      row([tb(30, 'Bus'), tb(31, 'Truck'), tb(32, 'Axis ↻')]),
      label(str('STR_ONEWAY'), { minHeight: 14 }),
      row([tb(40, '1-way ↻', 90)]),
      label(str('STR_BRIDGE_TUNNEL'), { minHeight: 14 }),
      row([tb(50, 'Bridge', 60), tb(51, 'Tunnel', 60), tb(52, 'Type ↻', 60), tb(53, '⋯', 24)]),
      // R2 (spec 101 §5.2): `convert_road` shipped in K1 and had no button.
      label(str('STR_CONVERT'), { minHeight: 14 }),
      row([tb(60, 'To road', 66), tb(61, 'To tram', 66)]),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_ROAD_CONSTRUCTION'), x: 20, y: 150 });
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
  win.onClick(30, () => hooks.setTool('drive_through_stop', { truck: 0, axis: stopAxis }));
  win.onClick(31, () => hooks.setTool('drive_through_stop', { truck: 1, axis: stopAxis }));
  win.onClick(32, () => {
    stopAxis = stopAxis ? 0 : 1;
  });
  win.onClick(40, () => hooks.setTool('road_oneway'));
  win.onClick(50, () => hooks.setTool('road_bridge', { bridgeType }));
  win.onClick(51, () => hooks.setTool('road_tunnel'));
  win.onClick(52, () => {
    bridgeType = (bridgeType + 1) % 12; // BRIDGE_SPECS tiers
  });
  // RoadType.Road = 0, Tram = 1 (sim/road.ts) — the command's `rtt` field.
  win.onClick(60, () => hooks.setTool('convert_road', { rtt: 0 }));
  win.onClick(61, () => hooks.setTool('convert_road', { rtt: 1 }));
  // U3 (spec 49): the real picker windows.
  win.onClick(14, () => hooks.openDepotPicker?.());
  win.onClick(53, () => hooks.openBridgePicker?.());
  win.setTooltip(14, str('STR_DEPOT_ORIENTATION_PICKER'));
  win.setTooltip(53, str('STR_BRIDGE_TYPE_LIST'));
  mgr.add(win);
  return win;
}
