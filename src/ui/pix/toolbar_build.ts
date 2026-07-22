/**
 * Build toolbar (pixel engine) — the top-level build tool strip. Each button
 * activates a tool on the tool-state machine or opens a sub-toolbar (rail/road/
 * water/air land in U2c/U2d). Coexists with the existing HTML toolbar.
 * Spec docs/spec/31-build-tools.md §5.
 */

import { PixWindow, type PixWindowManager } from './window';
import { hbox, textBtn } from './widget';

export interface BuildToolbarHooks {
  openLand?: () => void;
  openRail?: () => void;
  openRoad?: () => void;
  openWater?: () => void;
  openAir?: () => void;
  openEditor?: () => void;
}

const btn = (id: number, text: string) =>
  textBtn(id, text, { minWidth: 50, minHeight: 20 });

export function openBuildToolbar(
  mgr: PixWindowManager,
  hooks: BuildToolbarHooks,
): PixWindow {
  const root = hbox(
    [btn(1, 'Land'), btn(2, 'Rail'), btn(3, 'Road'), btn(4, 'Water'), btn(5, 'Air'), btn(6, 'Editor')],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Build', x: 20, y: 68 });
  win.onClick(1, () => hooks.openLand?.());
  win.onClick(2, () => hooks.openRail?.());
  win.onClick(3, () => hooks.openRoad?.());
  win.onClick(4, () => hooks.openWater?.());
  win.onClick(5, () => hooks.openAir?.());
  win.onClick(6, () => hooks.openEditor?.());
  mgr.add(win);
  return win;
}
