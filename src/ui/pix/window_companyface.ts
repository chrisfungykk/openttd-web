/**
 * Company manager face window (S4, spec 58 §7) —
 * `SelectCompanyManagerFaceWindow` (company_gui.cpp).
 *
 * A style picker plus one ± stepper per *active* face variable: toggling the
 * moustache off removes its style control, because those bits become free
 * (`GetActiveFaceVars`, company_manager_face.h:140-151). The portrait itself is
 * a placeholder until the face sprites land — spec 58 §9 records the deferral —
 * so the window is the editor, not the renderer.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, panel } from './widget';
import {
  faceControls, faceStyleNames, faceVarsFor,
  activeFaceVars, changeFaceBits, isValidFace,
} from '../company_windows';

const PORTRAIT = 1;
const STYLE_PREV = 2;
const STYLE_NEXT = 3;
const RANDOM = 4;
const ACCEPT = 5;
const CANCEL = 6;
const DEC_BASE = 100;
const INC_BASE = 200;

const PORTRAIT_W = 96;
const PORTRAIT_H = 118;

export interface CompanyFaceHooks {
  /** Issue `set_company_face`. */
  setFace: (style: number, bits: number) => void;
  /** A deterministic-enough source for the "random face" button. */
  random?: () => number;
  /**
   * D3 (spec 67): paint the portrait. Supplied by the app when the OpenGFX
   * base set is loaded; absent, the window keeps S4's placeholder box so the
   * steppers stay usable without face art.
   */
  drawPortrait?: (
    ctx: CanvasRenderingContext2D, style: number, bits: number,
    x: number, y: number, w: number, h: number,
  ) => boolean;
}

export function openCompanyFace(
  mgr: PixWindowManager,
  initial: { style: number; bits: number },
  hooks: CompanyFaceHooks,
): PixWindow {
  let style = initial.style;
  let bits = initial.bits >>> 0;

  const build = () => {
    const vars = faceVarsFor(style);
    const controls = faceControls(style, bits, activeFaceVars(bits, vars));
    const names = faceStyleNames();

    const rows = controls.map((c, i) => hbox([
      label(c.label !== '' ? c.label : `Feature ${c.position}`, { minWidth: 96, minHeight: 18 }),
      textBtn(DEC_BASE + i, '‹', { minWidth: 22, minHeight: 18 }),
      label(`${c.value + 1}/${c.validValues}`, { minWidth: 46, minHeight: 18 }),
      textBtn(INC_BASE + i, '›', { minWidth: 22, minHeight: 18 }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        panel({ id: PORTRAIT, minWidth: PORTRAIT_W, minHeight: PORTRAIT_H }),
        vbox([
          hbox([
            textBtn(STYLE_PREV, '‹', { minWidth: 22, minHeight: 18 }),
            label(names[style] ?? `Style ${style}`, { minWidth: 120, minHeight: 18 }),
            textBtn(STYLE_NEXT, '›', { minWidth: 22, minHeight: 18 }),
          ], { space: 2 }),
          ...rows,
        ], { space: 2 }),
      ], { space: 4 }),
      hbox([
        textBtn(RANDOM, str('STR_RANDOM'), { minWidth: 76, minHeight: 20 }),
        textBtn(CANCEL, str('STR_BUTTON_CANCEL'), { minWidth: 76, minHeight: 20 }),
        textBtn(ACCEPT, str('STR_ACCEPT'), { minWidth: 76, minHeight: 20 }),
      ], { space: 4 }),
    ], { space: 3, pad: [4, 4, 4, 4] });

    const postDraw = (ctx: CanvasRenderingContext2D, w: PixWindow): void => {
      const r = w.widgetRect(PORTRAIT);
      if (!r) return;
      ctx.save();
      ctx.fillStyle = '#20293a';
      ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      ctx.strokeStyle = '#4a5670';
      ctx.strokeRect(r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5);
      // D3: the real portrait, when the base set is loaded. A false return
      // means the face art is absent, and S4's hex readout stands in.
      if (hooks.drawPortrait?.(ctx, style, bits, r.x + 3, r.y + 3, r.w - 6, r.h - 6)) {
        ctx.restore();
        return;
      }
      // The face bits, shown as the hex the sprites will eventually resolve —
      // enough to see that the steppers actually change the face.
      ctx.fillStyle = '#8fa4c8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`style ${style}`, r.x + r.w / 2, r.y + r.h / 2 - 8);
      ctx.fillText(`0x${bits.toString(16).padStart(8, '0')}`, r.x + r.w / 2, r.y + r.h / 2 + 8);
      ctx.restore();
    };
    return { root, postDraw, controls };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_COMPANY_MANAGER_FACE'), x: 260, y: 100 });
  win.postDraw = current.postDraw;

  const apply = (): void => {
    current = build();
    win.applyContent(current.root, current.postDraw);
    wire();
  };

  const stepStyle = (delta: number): void => {
    const n = faceStyleNames().length;
    style = (style + delta + n) % n;
    // A face valid for one style may be invalid for the next; repair rather
    // than refuse, which is what upstream's ScaleAllCompanyManagerFaceBits does.
    if (!isValidFace(bits, faceVarsFor(style))) bits = 0;
    apply();
  };

  function wire(): void {
    win.setTooltip(STYLE_PREV, str('STR_PREVIOUS_FACE_STYLE'));
    win.setTooltip(STYLE_NEXT, str('STR_NEXT_FACE_STYLE'));
    win.onClick(STYLE_PREV, () => stepStyle(-1));
    win.onClick(STYLE_NEXT, () => stepStyle(+1));
    win.onClick(RANDOM, () => {
      const vars = faceVarsFor(style);
      let next = (hooks.random?.() ?? 0) >>> 0;
      // Wrap every active variable into range instead of rejecting the roll.
      const active = activeFaceVars(next, vars);
      for (let i = 0; i < vars.length; i++) {
        if ((active & (1 << i)) === 0) continue;
        if (vars[i]!.length === 0) continue;
        next = changeFaceBits(next, vars[i]!, 0);
      }
      bits = next >>> 0;
      apply();
    });
    win.onClick(CANCEL, () => win.close());
    win.onClick(ACCEPT, () => { hooks.setFace(style, bits); win.close(); });

    const vars = faceVarsFor(style);
    current.controls.forEach((c, i) => {
      const v = vars[c.index]!;
      win.onClick(DEC_BASE + i, () => { bits = changeFaceBits(bits, v, -1) >>> 0; apply(); });
      win.onClick(INC_BASE + i, () => { bits = changeFaceBits(bits, v, +1) >>> 0; apply(); });
    });
  }
  wire();

  mgr.add(win);
  return win;
}
