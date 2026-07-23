/**
 * Vehicle-details window (UI2) — the "details" tab of OTTD's vehicle window
 * (vehicle_gui.cpp / train_gui.cpp). Pure presentation: the app computes the
 * detail snapshot and formats it via `vehicleDetailLines`; this window just
 * stacks the strings (honours the pix no-sim-internals boundary).
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { NWidgetPart } from './types';

export function openVehicleDetails(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
): PixWindow {
  const build = (): NWidgetPart => {
    const lines = provider();
    const body = (lines.length > 0 ? lines : ['(no vehicle)']).map(
      (s) => label(s, { minWidth: 300, minHeight: 14 }),
    );
    return vbox(
      [label(title, { minWidth: 300, minHeight: 16 }), ...body],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };
  const win = new PixWindow(build(), { title: 'Vehicle Details', x: 170, y: 100 });
  win.refresh = (): void => win.applyContent(build());
  mgr.add(win);
  return win;
}
