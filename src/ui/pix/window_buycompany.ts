/**
 * Buy-company dialog (S4, spec 58 §5) — `WC_BUY_COMPANY`
 * (`WID_BC_FACE`/`QUESTION`/`NO`/`YES`, misc_gui.cpp `BuyCompanyWindow`).
 *
 * Opens when a bankrupt rival offers itself to you, or on an explicit hostile
 * bid. The portrait panel is a placeholder box until the face sprites land
 * (spec 58 §9); everything else is the real dialog.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, panel } from './widget';
import { formatMoney, type BuyCompanyView } from '../company_windows';

const FACE_PANEL = 1;
const YES = 2;
const NO = 3;
const FACE_W = 92;
const FACE_H = 110;
const BODY_W = 260;

export interface BuyCompanyHooks {
  /** Issue the `buy_company` command. */
  buy: (targetId: number, hostile: boolean) => void;
}

/** Wrap `text` to `cols` characters, breaking on spaces. */
function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line === '') { line = word; continue; }
    if (line.length + 1 + word.length > cols) { out.push(line); line = word; }
    else line += ` ${word}`;
  }
  if (line !== '') out.push(line);
  return out;
}

export function openBuyCompany(
  mgr: PixWindowManager,
  view: BuyCompanyView,
  hooks: BuyCompanyHooks,
): PixWindow {
  const build = () => vbox([
    hbox([
      panel({ id: FACE_PANEL, minWidth: FACE_W, minHeight: FACE_H }),
      vbox([
        label(view.name, { minWidth: BODY_W, minHeight: 16 }),
        ...wrap(view.question, 34).map((l) => label(l, { minWidth: BODY_W, minHeight: 14 })),
        label(`Price: ${formatMoney(view.price)}`, { minHeight: 16 }),
        label(view.hostile ? 'Hostile takeover — priced live' : 'Bankruptcy offer — price fixed', { minHeight: 14 }),
      ], { space: 2 }),
    ], { space: 4 }),
    hbox([
      textBtn(NO, str('STR_NO'), { minWidth: 80, minHeight: 20 }),
      textBtn(YES, str('STR_YES'), { minWidth: 80, minHeight: 20 }),
    ], { space: 6 }),
  ], { space: 4, pad: [4, 4, 4, 4] });

  const win = new PixWindow(build(), {
    title: view.hostile ? 'Buy Company' : 'Company Takeover',
    x: 240,
    y: 120,
  });

  // The portrait: a framed placeholder with the president's initial, so the
  // dialog reads correctly before the face sprites exist.
  win.postDraw = (ctx, w): void => {
    const r = w.widgetRect(FACE_PANEL);
    if (!r) return;
    ctx.save();
    ctx.fillStyle = '#20293a';
    ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
    ctx.strokeStyle = '#4a5670';
    ctx.strokeRect(r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5);
    ctx.fillStyle = '#8fa4c8';
    ctx.font = '32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(view.name.charAt(0).toUpperCase(), r.x + r.w / 2, r.y + r.h / 2);
    ctx.restore();
  };

  win.setTooltip(YES, str('STR_BUY_THIS_COMPANY'));
  win.setTooltip(NO, str('STR_DECLINE_THE_OFFER'));
  win.onClick(YES, () => { hooks.buy(view.targetId, view.hostile); win.close(); });
  win.onClick(NO, () => win.close());

  mgr.add(win);
  return win;
}
