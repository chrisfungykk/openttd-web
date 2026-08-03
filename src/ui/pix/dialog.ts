/**
 * Pixel-engine dialogs — error window (red-tinted) for failed build commands.
 * Spec docs/spec/31-build-tools.md §4.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, textBtn } from './widget';

export function openErrorWindow(mgr: PixWindowManager, message: string): PixWindow {
  const w = Math.max(180, message.length * 8 + 16);
  const root = vbox(
    [
      label(message, { minWidth: w, minHeight: 18 }),
      textBtn(1, str('STR_BUTTON_OK'), { minWidth: 60, minHeight: 16, fill: { x: 1, y: 0 } }),
    ],
    { space: 4, pad: [4, 4, 4, 4] },
  );
  const win = new PixWindow(root, { title: str('STR_ERROR'), x: 160, y: 130, colour: '#3a2030' });
  win.onClick(1, () => win.close());
  mgr.add(win);
  return win;
}
