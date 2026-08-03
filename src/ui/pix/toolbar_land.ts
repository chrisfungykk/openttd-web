/**
 * Landscaping toolbar (pixel engine, U2d): raise / lower / level / trees /
 * dynamite. Drives terraform / level_land / plant_tree / clear_land via the
 * tool FSM. Spec docs/spec/31-build-tools.md §5.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface LandToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  openSigns?: () => void;
  /** U3 (spec 49 §5-§7): tree grid, fund industry, found town. */
  openTreePicker?: () => void;
  openFundIndustry?: () => void;
  openFoundTown?: () => void;
}

const tb = (id: number, text: string, w = 60) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });

export function openLandToolbar(
  mgr: PixWindowManager,
  hooks: LandToolbarHooks,
): PixWindow {
  const root = vbox(
    [
      label(str('STR_LANDSCAPING'), { minWidth: 150, minHeight: 14 }),
      hbox([tb(1, 'Raise'), tb(2, 'Lower')], { space: 2 }),
      hbox([tb(3, 'Level'), tb(4, 'Trees')], { space: 2 }),
      hbox([tb(5, 'Dynamite', 122)], { space: 2 }),
      hbox([tb(6, 'Buy land'), tb(7, 'Sign')], { space: 2 }),
      hbox([tb(8, 'Sign list', 122)], { space: 2 }),
      hbox([tb(9, 'Trees ⋯'), tb(10, 'Fund industry', 122)], { space: 2 }),
      hbox([tb(11, 'Found town', 122)], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_LANDSCAPING'), x: 20, y: 150 });
  win.onClick(1, () => hooks.setTool('terraform', { up: 1 }));
  win.onClick(2, () => hooks.setTool('terraform', { up: 0 }));
  win.onClick(3, () => hooks.setTool('level', { mode: 0 }));
  win.onClick(4, () => hooks.setTool('tree'));
  win.onClick(5, () => hooks.setTool('clear'));
  win.onClick(6, () => hooks.setTool('buy_land'));
  win.onClick(7, () => hooks.setTool('sign'));
  win.onClick(8, () => hooks.openSigns?.());
  // U3 (spec 49): the picker windows.
  win.onClick(9, () => hooks.openTreePicker?.());
  win.onClick(10, () => hooks.openFundIndustry?.());
  win.onClick(11, () => hooks.openFoundTown?.());
  win.setTooltip(9, str('STR_TREE_PICKER_TOOLTIP'));
  win.setTooltip(10, str('STR_FUND_A_NEW_INDUSTRY'));
  win.setTooltip(11, str('STR_FOUND_A_NEW_TOWN'));
  mgr.add(win);
  return win;
}
