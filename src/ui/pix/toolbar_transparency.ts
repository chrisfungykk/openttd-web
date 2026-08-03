/**
 * Transparency toolbar (V5, spec 46 §3) — the pixel-engine port of upstream's
 * `TransparenciesWindow` (transparency_gui.cpp:29-165).
 *
 * Layout: one row of 9 buttons (lowered while that option's transparency bit is
 * set, a `🔒` corner marker while its lock bit is), then one full-width
 * invisibility strip drawn as 9 sub-bevels (lowered where the invisibility bit
 * is set), with the `TO_TEXT` column skipped — it has no invisibility button
 * (transparency_gui.cpp:62).
 *
 * Click routing (transparency_gui.cpp:73-105): ctrl-click a button = lock,
 * plain click = transparency, click in the strip = invisibility for whichever
 * column it fell under.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, imgBtn, panel } from './widget';
import { drawBevel, drawText } from './draw';
import {
  TRANSPARENCY_OPTIONS, TransparencyState, TransparencyOption,
} from '../../render/transparency';

const BTN_W = 30;
const BTN_H = 22;
const STRIP_H = 13;
/** Widget id base for the option buttons (`WID_TT_BEGIN`). */
const WID_TT_BEGIN = 1;
/** The invisibility strip panel (`WID_TT_BUTTONS`). */
const WID_TT_BUTTONS = 100;

export function openTransparencyToolbar(
  mgr: PixWindowManager,
  state: TransparencyState,
): PixWindow {
  const buttons = TRANSPARENCY_OPTIONS.map((o, i) =>
    imgBtn(WID_TT_BEGIN + i, o.glyph, { minWidth: BTN_W, minHeight: BTN_H }));
  const root = vbox(
    [
      hbox(buttons, { space: 1 }),
      panel({ id: WID_TT_BUTTONS, minWidth: BTN_W * 9 + 8, minHeight: STRIP_H }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_TRANSPARENCY_OPTIONS'), x: 24, y: 96 });

  TRANSPARENCY_OPTIONS.forEach((o, i) => {
    win.onClickMod(WID_TT_BEGIN + i, ({ ctrl }) => {
      if (ctrl) state.toggleLock(o.opt);
      else state.toggleTransparency(o.opt);
    });
  });

  // Strip click: resolve the column from the x offset within the panel, mirroring
  // upstream's "which button's x-range contains the click" scan (gui:87-96).
  win.onClickAt(WID_TT_BUTTONS, (localX) => {
    const strip = win.widgetRect(WID_TT_BUTTONS);
    const first = win.widgetRect(WID_TT_BEGIN);
    if (!strip || !first) return;
    const col = columnAt(localX + strip.x - first.x);
    if (col === null) return;
    const o = TRANSPARENCY_OPTIONS[col];
    if (!o || !o.invisible) return; // TO_TEXT column is inert
    state.toggleInvisibility(o.opt);
  });

  // The buttons' lowered state + lock markers + the strip are all derived from
  // the live masks, so they are painted in the custom pass rather than baked
  // into widget state (upstream repaints from `OnPaint`/`OnInvalidateData`).
  win.postDraw = (ctx, w): void => {
    const first = w.widgetRect(WID_TT_BEGIN);
    TRANSPARENCY_OPTIONS.forEach((o, i) => {
      const r = w.widgetRect(WID_TT_BEGIN + i);
      if (!r) return;
      if (state.isTransparent(o.opt)) {
        drawBevel(ctx, r.x, r.y, r.w, r.h, 'lowered', r.colour ?? '#243040');
        drawText(ctx, r.x, r.y, r.w, r.h, o.glyph, 'center');
      }
      // Lock marker in the top-left corner (`DrawSprite(SPR_LOCK, ...)`, gui:56).
      if (state.isLocked(o.opt)) {
        ctx.save();
        ctx.font = "9px 'IBM Plex Mono', ui-monospace, monospace";
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#ffd479';
        ctx.fillText('▪', r.x + 2, r.y + 2);
        ctx.restore();
      }
    });
    const strip = w.widgetRect(WID_TT_BUTTONS);
    if (!strip || !first) return;
    TRANSPARENCY_OPTIONS.forEach((o, i) => {
      if (!o.invisible) return;
      const r = w.widgetRect(WID_TT_BEGIN + i);
      if (!r) return;
      drawBevel(
        ctx, r.x, strip.y + 1, r.w, strip.h - 2,
        state.isInvisible(o.opt) ? 'lowered' : 'raised', '#31513a', // COLOUR_PALE_GREEN
      );
    });
  };

  mgr.add(win);
  return win;
}

/**
 * Which option column an x offset (relative to the first button's left edge)
 * falls in, or null when past the last button. Pure — the vitest seam for the
 * strip hit-test.
 */
export function columnAt(offsetX: number, buttonWidth = BTN_W, space = 1): number | null {
  if (offsetX < 0) return null;
  const pitch = buttonWidth + space;
  const col = Math.floor(offsetX / pitch);
  if (col >= TRANSPARENCY_OPTIONS.length) return null;
  // Past this button's right edge but before the next starts = in the gap.
  if (offsetX - col * pitch >= buttonWidth) return null;
  return col;
}

/** Re-export for the app's hotkey wiring convenience. */
export { TransparencyOption };
