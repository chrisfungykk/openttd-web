/**
 * Fleet / vehicle-list window (UI2) — all vehicles by type, mirroring OTTD's
 * vehicle-list window (vehicle_gui.cpp). Pure presentation: the app computes the
 * per-vehicle rows (id / type / state / profit). The orders + details panes are
 * follow-ons in the UI2 backlog.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { NWidgetPart } from './types';

export function openFleetList(mgr: PixWindowManager, provider: () => string[]): PixWindow {
  const build = (): NWidgetPart => {
    const rows = provider();
    const body = (rows.length > 0 ? rows : ['(no vehicles)']).map(
      (s) => label(s, { minWidth: 300, minHeight: 14 }),
    );
    return vbox(
      [label('Fleet', { minWidth: 300, minHeight: 16 }), ...body],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };
  const win = new PixWindow(build(), { title: 'Vehicle List', x: 150, y: 90 });
  win.refresh = (): void => win.applyContent(build());
  mgr.add(win);
  return win;
}
