/**
 * Pixel-engine dialogs — error window (red-tinted) for failed build commands.
 * Spec docs/spec/31-build-tools.md §4, extended R7 (spec 106 §5).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, textBtn } from './widget';

/**
 * R7 (spec 106 §5): the failing tile, and what to do about it.
 *
 * Upstream's `ErrorMessageData` stores the tile's world position
 * (error_gui.cpp:82-91) but never offers a click — it uses the position to
 * *place the window* near the fault and paints a red square on the tile
 * (`SetRedErrorSquare`, viewport.cpp:2601), on the assumption that the fault is
 * already on screen. Our 3D viewport carries no such assumption, so the tile
 * gets a button instead.
 */
export interface ErrorLocate {
  tile: number;
  /** Scroll the viewport to `tile` (upstream: `ScrollMainWindowToTile`). */
  onLocate: (tile: number) => void;
}

export function openErrorWindow(
  mgr: PixWindowManager,
  message: string,
  locate?: ErrorLocate,
): PixWindow {
  const w = Math.max(180, message.length * 8 + 16);
  const children = [
    label(message, { minWidth: w, minHeight: 18 }),
  ];
  if (locate) {
    children.push(
      textBtn(2, str('STR_ERROR_LOCATE'), { minWidth: 60, minHeight: 16, fill: { x: 1, y: 0 } }),
    );
  }
  children.push(
    textBtn(1, str('STR_BUTTON_OK'), { minWidth: 60, minHeight: 16, fill: { x: 1, y: 0 } }),
  );
  const root = vbox(children, { space: 4, pad: [4, 4, 4, 4] });
  const win = new PixWindow(root, { title: str('STR_ERROR'), x: 160, y: 130, colour: '#3a2030' });
  win.onClick(1, () => win.close());
  if (locate) {
    // Locate and close: the window has done its job once you are looking at the
    // problem, and leaving it up would cover the thing it just pointed at.
    win.onClick(2, () => {
      locate.onLocate(locate.tile);
      win.close();
    });
  }
  mgr.add(win);
  return win;
}
