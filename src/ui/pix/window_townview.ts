/**
 * Town Directory / view window (UI3) — population, houses, growth, and city
 * status per town, mirroring OTTD's town-view + town-directory windows
 * (town_gui.cpp). Pure presentation: the app computes the fact rows.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { NWidgetPart } from './types';

export function openTownView(mgr: PixWindowManager, provider: () => string[]): PixWindow {
  const build = (): NWidgetPart => {
    const rows = provider();
    const body = (rows.length > 0 ? rows : ['(no towns)']).map(
      (s) => label(s, { minWidth: 260, minHeight: 14 }),
    );
    return vbox(
      [label('Town Directory', { minWidth: 260, minHeight: 16 }), ...body],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };
  const win = new PixWindow(build(), { title: 'Towns', x: 160, y: 100 });
  win.refresh = (): void => win.applyContent(build());
  mgr.add(win);
  return win;
}
