/**
 * Extra viewport window (U6, spec 52 §1) — `WID_EV_*`.
 *
 * A second view of the map with its own centre and zoom, plus upstream's two
 * transfer buttons. Upstream renders a real second viewport; we blit the
 * minimap at this window's own rect instead (spec 52 §4), which keeps the
 * independent scroll/zoom and the transfer semantics without a second 3D
 * render target.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, textBtn, spacer } from './widget';
import { drawText } from './draw';
import {
  defaultViewport, zoomStep, zoomDisabled, scrollTo, viewRect, tileAt,
  viewportTitle, type ViewportState,
} from '../extra_viewport';

const BODY_ID = 1100;
const ZOOM_IN_ID = 1101;
const ZOOM_OUT_ID = 1102;
const MAIN_TO_VIEW_ID = 1103;
const VIEW_TO_MAIN_ID = 1104;

const BODY_W = 260;
const BODY_H = 200;

export interface ExtraViewportHooks {
  mapSize: number;
  /** Per-tile colour for the blit — the smallmap's own colouring. */
  colorAt: (x: number, y: number) => [number, number, number];
  /** Where the main camera is looking (for VIEW_TO_MAIN's read). */
  mainCentre: () => { x: number; y: number };
  /** Move the main camera here (MAIN_TO_VIEW). */
  scrollMainTo: (x: number, y: number) => void;
  /** Window index, for the caption. */
  index?: number;
}

export function openExtraViewport(
  mgr: PixWindowManager,
  hooks: ExtraViewportHooks,
): PixWindow {
  const mapSize = hooks.mapSize;
  let view: ViewportState = defaultViewport(mapSize);

  // Offscreen buffer, repainted only when the view rect changes.
  const off = document.createElement('canvas');
  off.width = BODY_W;
  off.height = BODY_H;
  const offCtx = off.getContext('2d')!;
  let painted = '';

  const repaint = (): void => {
    const r = viewRect(view, mapSize);
    const key = `${r.left},${r.top},${r.right},${r.bottom}`;
    if (key === painted) return;
    painted = key;
    const img = offCtx.createImageData(off.width, off.height);
    const spanX = Math.max(1, r.right - r.left);
    const spanY = Math.max(1, r.bottom - r.top);
    for (let py = 0; py < off.height; py++) {
      const ty = r.top + Math.floor((py / off.height) * spanY);
      for (let px = 0; px < off.width; px++) {
        const tx = r.left + Math.floor((px / off.width) * spanX);
        const [cr, cg, cb] = hooks.colorAt(tx, ty);
        const idx = (py * off.width + px) * 4;
        img.data[idx] = cr;
        img.data[idx + 1] = cg;
        img.data[idx + 2] = cb;
        img.data[idx + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);
  };

  const build = () => {
    const dis = zoomDisabled(view, mapSize);
    return vbox(
      [
        spacer({ minWidth: BODY_W, minHeight: 0 }),
        inset('', { id: BODY_ID, minWidth: BODY_W, minHeight: BODY_H, fill: { x: 1, y: 1 } }),
        hbox(
          [
            textBtn(ZOOM_IN_ID, dis.in ? '(+)' : '+', { minWidth: 30, minHeight: 18 }),
            textBtn(ZOOM_OUT_ID, dis.out ? '(−)' : '−', { minWidth: 30, minHeight: 18 }),
            textBtn(MAIN_TO_VIEW_ID, str('STR_MAIN_HERE'), { minWidth: 96, minHeight: 18 }),
            textBtn(VIEW_TO_MAIN_ID, str('STR_HERE_MAIN'), { minWidth: 96, minHeight: 18 }),
          ],
          { space: 2 },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: viewportTitle(hooks.index ?? 0),
    persistKey: 'extraviewport',
    resizable: true,
  });

  const apply = (): void => {
    win.applyContent(build(), win.postDraw);
    wire();
  };

  function wire(): void {
    win.setTooltip(BODY_ID, str('STR_CLICK_TO_SCROLL_THIS_VIEW'));
    win.setTooltip(ZOOM_IN_ID, str('STR_ZOOM_THIS_VIEW_IN'));
    win.setTooltip(ZOOM_OUT_ID, str('STR_ZOOM_THIS_VIEW_OUT'));
    win.setTooltip(MAIN_TO_VIEW_ID, str('STR_MOVE_THE_MAIN_VIEW_TO_THIS'));
    win.setTooltip(VIEW_TO_MAIN_ID, str('STR_MOVE_THIS_VIEW_TO_THE_MAIN'));
    win.onClick(ZOOM_IN_ID, () => { view = zoomStep(view, -1, mapSize); apply(); });
    win.onClick(ZOOM_OUT_ID, () => { view = zoomStep(view, +1, mapSize); apply(); });
    win.onClick(MAIN_TO_VIEW_ID, () => hooks.scrollMainTo(view.cx, view.cy));
    win.onClick(VIEW_TO_MAIN_ID, () => {
      const c = hooks.mainCentre();
      view = scrollTo(view, c.x, c.y, mapSize);
      apply();
    });
    win.onClickAt(BODY_ID, (lx, ly) => {
      const rect = win.widgetRect(BODY_ID);
      const t = tileAt(view, lx, ly, rect?.w ?? BODY_W, rect?.h ?? BODY_H, mapSize);
      view = scrollTo(view, t.x, t.y, mapSize);
      apply();
    });
  }
  wire();

  win.postDraw = (ctx, w): void => {
    const body = w.widgetRect(BODY_ID);
    if (!body) return;
    repaint();
    ctx.save();
    ctx.beginPath();
    ctx.rect(body.x, body.y, body.w, body.h);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, body.x, body.y, body.w, body.h);
    ctx.restore();
    drawText(
      ctx, body.x + 2, body.y + body.h - 14, body.w - 4, 14,
      `${view.cx}, ${view.cy}  ·  ${view.zoom} tiles`, 'left', '#e8eef5',
    );
  };

  /** QA/debug probe: the window's own view state. */
  (win as unknown as Record<string, unknown>)['viewState'] = (): ViewportState => view;

  mgr.add(win);
  return win;
}
