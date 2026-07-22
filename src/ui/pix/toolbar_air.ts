/**
 * Airport toolbar (pixel engine, U2d). Places an airport via build_airport.
 * Layout selection (small/large/international/heliport) + airport FSM depth
 * land in B7. Spec docs/spec/31-build-tools.md §5.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface AirToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
}

const tb = (id: number, text: string, w = 88) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });

export function openAirToolbar(
  mgr: PixWindowManager,
  hooks: AirToolbarHooks,
): PixWindow {
  const root = vbox(
    [
      label('Airport', { minWidth: 120, minHeight: 14 }),
      hbox([tb(1, 'Airport')], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: 'Airport', x: 20, y: 150 });
  win.onClick(1, () => hooks.setTool('airport'));
  mgr.add(win);
  return win;
}
