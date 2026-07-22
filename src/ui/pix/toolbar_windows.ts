/**
 * Windows toolbar (Track W) — opens the parity windows on the pixel engine.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, textBtn } from './widget';

export interface WindowsToolbarHooks {
  openNews: () => void;
  openGraphs: () => void;
  openSubsidies: () => void;
  openCompany: () => void;
  openSettings: () => void;
  openHelp: () => void;
}

const tb = (id: number, text: string) => textBtn(id, text, { minWidth: 82, minHeight: 20 });

export function openWindowsToolbar(
  mgr: PixWindowManager,
  hooks: WindowsToolbarHooks,
): PixWindow {
  const root = vbox(
    [
      hbox([tb(1, 'News'), tb(2, 'Finances'), tb(3, 'Subsidies')], { space: 2 }),
      hbox([tb(4, 'Company'), tb(5, 'Settings'), tb(6, 'Help')], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Windows', x: 330, y: 68 });
  win.onClick(1, () => hooks.openNews());
  win.onClick(2, () => hooks.openGraphs());
  win.onClick(3, () => hooks.openSubsidies());
  win.onClick(4, () => hooks.openCompany());
  win.onClick(5, () => hooks.openSettings());
  win.onClick(6, () => hooks.openHelp());
  mgr.add(win);
  return win;
}
