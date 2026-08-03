/**
 * Pixel widget engine — demo window (parity proof + QA hook).
 * Exercises panel/label/button/inset/scrollbar layout + click routing.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, inset, scrollbar } from './widget';

export function openDemoWindow(mgr: PixWindowManager): PixWindow {
  const root = vbox(
    [
      label(str('STR_PIXEL_WIDGET_ENGINE'), { minWidth: 180, minHeight: 16 }),
      inset(str('STR_LAYOUT_BEVEL_CLICK'), { minWidth: 180, minHeight: 16, pad: [2, 0, 2, 0] }),
      hbox(
        [
          textBtn(1, str('STR_BUTTON_OK'), { minWidth: 80, minHeight: 16, fill: { x: 1, y: 0 } }),
          textBtn(2, str('STR_CLOSE'), { minWidth: 80, minHeight: 16, fill: { x: 1, y: 0 } }),
          scrollbar(3, { minHeight: 16 }),
        ],
        { space: 4 },
      ),
    ],
    { space: 3 },
  );
  const win = new PixWindow(root, { title: str('STR_WIDGET_DEMO'), x: 96, y: 96 });
  win.onClick(1, () => console.log('[pix] OK clicked'));
  win.onClick(2, () => win.close());
  mgr.add(win);
  return win;
}
