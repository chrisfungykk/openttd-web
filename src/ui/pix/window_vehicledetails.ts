/**
 * Vehicle-details window (UI2) — the "details" tab of OTTD's vehicle window
 * (vehicle_gui.cpp / train_gui.cpp). Pure presentation: the app computes the
 * detail snapshot and formats it via `vehicleDetailLines`; this window just
 * stacks the strings (honours the pix no-sim-internals boundary).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';
import type { WindowAction } from './window_orders';

export function openVehicleDetails(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: WindowAction[] = [],
): PixWindow {
  const build = (): NWidgetPart => {
    const lines = provider();
    const body = (lines.length > 0 ? lines : ['(no vehicle)']).map(
      (s) => label(s, { minWidth: 300, minHeight: 14 }),
    );
    const children: NWidgetPart[] = [label(title, { minWidth: 300, minHeight: 16 })];
    if (actions.length > 0) {
      children.push(
        hbox(
          actions.map((a, i) => textBtn(i + 1, a.text, { minWidth: 80, minHeight: 18 })),
          { space: 2 },
        ),
      );
    }
    children.push(...body);
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };
  const win = new PixWindow(build(), { title: str('STR_VEHICLE_DETAILS_CAPTION'), x: 170, y: 100 });
  win.refresh = (): void => win.applyContent(build());
  actions.forEach((a, i) => win.onClick(i + 1, a.onClick));
  mgr.add(win);
  return win;
}
