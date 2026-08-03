/**
 * Water construction toolbar (pixel engine, U2d): canal / lock / dock / buoy.
 * Buoy is a placeholder (orderable buoys land in B4). Drives build_canal /
 * build_lock / build_dock via the tool FSM. Spec docs/spec/31-build-tools.md §5.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface WaterToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
}

const tb = (id: number, text: string, w = 48) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });

export function openWaterToolbar(
  mgr: PixWindowManager,
  hooks: WaterToolbarHooks,
): PixWindow {
  const root = vbox(
    [
      label(str('STR_WATER'), { minWidth: 200, minHeight: 14 }),
      hbox([tb(1, 'Canal'), tb(2, 'Lock'), tb(3, 'Dock'), tb(4, 'Buoy')], { space: 2 }),
      // S6 (spec 60 §2): a two-tile ship depot, along X or Y.
      hbox([tb(5, 'Depot ↔'), tb(6, 'Depot ↕')], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_WATER_CONSTRUCTION'), x: 20, y: 150 });
  win.onClick(1, () => hooks.setTool('canal'));
  win.onClick(2, () => hooks.setTool('lock', { dir: 0 }));
  win.onClick(3, () => hooks.setTool('dock'));
  win.onClick(4, () => hooks.setTool('buoy'));
  win.onClick(5, () => hooks.setTool('build_ship_depot', { axis: 0 }));
  win.onClick(6, () => hooks.setTool('build_ship_depot', { axis: 1 }));
  mgr.add(win);
  return win;
}
