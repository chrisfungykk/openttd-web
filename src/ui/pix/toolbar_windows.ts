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
  // UI-I2 reachability: the object-list / graph windows that were console-only.
  openFleet: () => void;
  openTowns: () => void;
  openStations: () => void;
  openIndustries: () => void;
  openCompanyStats: () => void;
  openEconomyGraphs: () => void;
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
      hbox([tb(7, 'Fleet'), tb(8, 'Towns'), tb(9, 'Stations')], { space: 2 }),
      hbox([tb(10, 'Industries'), tb(11, 'Co Stats'), tb(12, 'Graphs')], { space: 2 }),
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
  win.onClick(7, () => hooks.openFleet());
  win.onClick(8, () => hooks.openTowns());
  win.onClick(9, () => hooks.openStations());
  win.onClick(10, () => hooks.openIndustries());
  win.onClick(11, () => hooks.openCompanyStats());
  win.onClick(12, () => hooks.openEconomyGraphs());
  mgr.add(win);
  return win;
}
