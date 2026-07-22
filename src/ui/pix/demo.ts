/**
 * Pixel widget engine — demo window (parity proof + QA hook).
 * Exercises panel/label/button/inset/scrollbar layout + click routing.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, inset, scrollbar } from './widget';

export function openDemoWindow(mgr: PixWindowManager): PixWindow {
  const root = vbox(
    [
      label('Pixel widget engine', { minWidth: 180, minHeight: 16 }),
      inset('layout · bevel · click', { minWidth: 180, minHeight: 16, pad: [2, 0, 2, 0] }),
      hbox(
        [
          textBtn(1, 'OK', { minWidth: 80, minHeight: 16, fill: { x: 1, y: 0 } }),
          textBtn(2, 'Close', { minWidth: 80, minHeight: 16, fill: { x: 1, y: 0 } }),
          scrollbar(3, { minHeight: 16 }),
        ],
        { space: 4 },
      ),
    ],
    { space: 3 },
  );
  const win = new PixWindow(root, { title: 'Widget Demo', x: 96, y: 96 });
  win.onClick(1, () => console.log('[pix] OK clicked'));
  win.onClick(2, () => win.close());
  mgr.add(win);
  return win;
}
