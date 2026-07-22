/**
 * Build toolbar (pixel engine) — the top-level build tool strip. Each button
 * activates a tool on the tool-state machine or opens a sub-toolbar (rail/road/
 * water/air land in U2c/U2d). Coexists with the existing HTML toolbar.
 * Spec docs/spec/31-build-tools.md §5.
 */

import { PixWindow, type PixWindowManager } from './window';
import { hbox, textBtn } from './widget';

export interface BuildToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  openRail?: () => void;
  openRoad?: () => void;
  openWater?: () => void;
  openAir?: () => void;
}

const btn = (id: number, text: string) =>
  textBtn(id, text, { minWidth: 44, minHeight: 20 });

export function openBuildToolbar(
  mgr: PixWindowManager,
  hooks: BuildToolbarHooks,
): PixWindow {
  const root = hbox(
    [
      btn(1, 'Rse'),
      btn(2, 'Lwr'),
      btn(3, 'Lvl'),
      btn(4, 'Clr'),
      btn(5, 'Rail'),
      btn(6, 'Road'),
      btn(7, 'Watr'),
      btn(8, 'Air'),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Build', x: 20, y: 68 });
  win.onClick(1, () => hooks.setTool('terraform', { up: 1 }));
  win.onClick(2, () => hooks.setTool('terraform', { up: 0 }));
  win.onClick(3, () => hooks.setTool('level', { mode: 0 }));
  win.onClick(4, () => hooks.setTool('clear'));
  win.onClick(5, () => hooks.openRail?.());
  win.onClick(6, () => hooks.openRoad?.());
  win.onClick(7, () => hooks.openWater?.());
  win.onClick(8, () => hooks.openAir?.());
  mgr.add(win);
  return win;
}
