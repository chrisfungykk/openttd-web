/**
 * Company colour / livery window (S4, spec 58 §7) —
 * `SelectCompanyLiveryWindow` (company_gui.cpp).
 *
 * A group tab strip (General / Trains / Road Vehicles / Ships / Aircraft) over
 * a list of schemes, each with a primary and secondary colour dropdown. A
 * non-default scheme may be reset to "Default", which clears its in-use flag
 * and makes it follow LS_DEFAULT again.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, panel } from './widget';
import {
  LIVERY_GROUPS, liveryRows, colourOptions, COLOUR_NAMES, COLOUR_PALETTE_INDEX,
  LiveryScheme, type Company,
} from '../company_windows';
import { DOS_PALETTE } from '../../render/palette';

const TAB_BASE = 100;
const PRIMARY_BASE = 200;
const SECONDARY_BASE = 300;
const SWATCH_BASE = 400;
const NAME_W = 150;
const COL_W = 96;
const SWATCH_W = 18;

export interface CompanyColourHooks {
  /** Issue `set_company_colour`. */
  setColour: (scheme: number, primary: boolean, colour: number) => void;
}

function css(colour: number): string {
  const idx = COLOUR_PALETTE_INDEX[colour] ?? 0;
  const i = idx * 4;
  return `rgb(${DOS_PALETTE[i] ?? 0},${DOS_PALETTE[i + 1] ?? 0},${DOS_PALETTE[i + 2] ?? 0})`;
}

/** The label a colour cell shows — "Default" while the scheme inherits. */
function cellLabel(colour: number, inUse: boolean, isDefaultScheme: boolean): string {
  if (!inUse && !isDefaultScheme) return 'Default';
  return COLOUR_NAMES[colour] ?? `Colour ${colour}`;
}

export function openCompanyColour(
  mgr: PixWindowManager,
  company: () => Company,
  hooks: CompanyColourHooks,
): PixWindow {
  let group = 0;

  const build = () => {
    const c = company();
    const rows = liveryRows(c, group);
    const tabs = hbox(
      LIVERY_GROUPS.map((g, i) =>
        textBtn(TAB_BASE + i, `${i === group ? '▣ ' : ''}${g.name}`, { minWidth: 88, minHeight: 18 })),
      { space: 1 },
    );
    const body = rows.map((r, i) => hbox([
      label(r.name, { minWidth: NAME_W, minHeight: 18 }),
      panel({ id: SWATCH_BASE + i * 2, minWidth: SWATCH_W, minHeight: 16 }),
      textBtn(PRIMARY_BASE + i, cellLabel(r.colour1, r.primaryInUse, r.scheme === LiveryScheme.Default), { minWidth: COL_W, minHeight: 18 }),
      panel({ id: SWATCH_BASE + i * 2 + 1, minWidth: SWATCH_W, minHeight: 16 }),
      textBtn(SECONDARY_BASE + i, cellLabel(r.colour2, r.secondaryInUse, r.scheme === LiveryScheme.Default), { minWidth: COL_W, minHeight: 18 }),
    ], { space: 3 }));

    const root = vbox([
      tabs,
      hbox([
        label(str('STR_SCHEME'), { minWidth: NAME_W, minHeight: 14 }),
        label(str('STR_PRIMARY'), { minWidth: SWATCH_W + COL_W + 3, minHeight: 14 }),
        label(str('STR_SECONDARY'), { minWidth: SWATCH_W + COL_W + 3, minHeight: 14 }),
      ], { space: 3 }),
      ...body,
    ], { space: 2, pad: [3, 3, 3, 3] });

    // The swatches are drawn, not text — the colour is the point.
    const postDraw = (ctx: CanvasRenderingContext2D, w: PixWindow): void => {
      rows.forEach((r, i) => {
        for (const [slot, colour] of [[0, r.colour1], [1, r.colour2]] as const) {
          const rect = w.widgetRect(SWATCH_BASE + i * 2 + slot);
          if (!rect) continue;
          ctx.fillStyle = css(colour);
          ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
          ctx.strokeStyle = '#0d1117';
          ctx.strokeRect(rect.x + 1.5, rect.y + 1.5, rect.w - 3, rect.h - 3);
        }
      });
    };
    return { root, postDraw, rows };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_COMPANY_COLOUR'), persistKey: 'companycolour' });
  win.postDraw = current.postDraw;

  const apply = (): void => {
    current = build();
    win.applyContent(current.root, current.postDraw);
    wire();
  };

  /** Only non-default schemes may be reset to "Default" (spec 58 §7). */
  const colourDropdown = (scheme: number, primary: boolean, selected: number) => () => {
    const opts = colourOptions(scheme !== LiveryScheme.Default);
    return {
      items: opts.map((o) => ({ label: o.label, value: o.value })),
      selected: opts.findIndex((o) => o.value === selected),
      onSelect: (value: number | string): void => {
        hooks.setColour(scheme, primary, Number(value));
        apply();
      },
    };
  };

  function wire(): void {
    LIVERY_GROUPS.forEach((g, i) => {
      win.setTooltip(TAB_BASE + i, `${g.name} liveries`);
      win.onClick(TAB_BASE + i, () => { group = i; apply(); });
    });
    current.rows.forEach((r, i) => {
      const p1 = r.primaryInUse || r.scheme === LiveryScheme.Default ? r.colour1 : 0xff;
      const p2 = r.secondaryInUse || r.scheme === LiveryScheme.Default ? r.colour2 : 0xff;
      win.onDropdown(PRIMARY_BASE + i, colourDropdown(r.scheme, true, p1));
      win.onDropdown(SECONDARY_BASE + i, colourDropdown(r.scheme, false, p2));
      win.setTooltip(PRIMARY_BASE + i, `Primary colour for ${r.name}`);
      win.setTooltip(SECONDARY_BASE + i, `Secondary colour for ${r.name}`);
    });
  }
  wire();

  mgr.add(win);
  return win;
}
