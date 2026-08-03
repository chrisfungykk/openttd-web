/**
 * Fund-industry + found-town windows (U3, spec 49 §6-§7).
 *
 * `WID_DPI_*` (industry_gui.cpp:520-600): the fundable-industry list, an info
 * panel and a FUND button. `WID_TF_*` (town_gui.cpp:1090-1290): size / city /
 * layout selection and a cost readout. Both were editor-only before U3.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, inset, textBtn, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  fundInfoLines, defaultFoundTown, foundTownCost, sizeAvailable,
  TOWN_SIZE_LABELS, TOWN_LAYOUT_LABELS, TownSize, TownLayout,
  type FundCandidate, type FundableSpec, type FoundTownState,
  type FundClimate,
} from '../pickers/fund_picker';

// ---- fund industry ------------------------------------------------------

const LIST_ID = 600;
const LIST_SCROLL = 601;
const INFO_ID = 602;
const FUND_ID = 603;

const ROW_H = 14;
const INFO_ROWS = 4;

export interface FundIndustryHooks {
  /** Fundable industries with their costs, re-read each refresh. */
  candidates: () => FundCandidate[];
  /** Full spec for the info panel. */
  specOf: (id: string) => FundableSpec | undefined;
  /** Arm the place-industry tool for the chosen spec. */
  onFund: (id: string) => void;
  money: (n: number) => string;
  /** N1: the map's climate, so role-named cargo resolves for the info panel. */
  climate?: () => FundClimate;
}

export function openFundIndustry(
  mgr: PixWindowManager,
  hooks: FundIndustryHooks,
): PixWindow {
  let rows = hooks.candidates();
  let selected = 0;
  let pos = 0;

  const visible = 8;
  const panelH = visible * ROW_H;
  const capacity = (): number => {
    const p = win.widgetRect(LIST_ID);
    return p ? Math.max(1, Math.floor(p.h / ROW_H)) : visible;
  };

  const build = () =>
    vbox(
      [
        spacer({ minWidth: 300, minHeight: 0 }),
        hbox(
          [
            inset('', { id: LIST_ID, minWidth: 300, minHeight: panelH, fill: { x: 1, y: 1 } }),
            // scrollbar shares the list body's fill so a resize grows both
            inset('', { id: LIST_SCROLL, minWidth: 12, minHeight: panelH, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
        inset('', { id: INFO_ID, minWidth: 300, minHeight: INFO_ROWS * ROW_H }),
        hbox([textBtn(FUND_ID, str('STR_FUND_NEW_INDUSTRY'), { minWidth: 314, minHeight: 18 })], { space: 2 }),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: str('STR_FUND_NEW_INDUSTRY_2'),
    persistKey: 'fundindustry',
    resizable: true,
  });

  win.setTooltip(LIST_ID, str('STR_CHOOSE_AN_INDUSTRY_TO_FUND'));
  win.setTooltip(FUND_ID, str('STR_PAY_THE_CONSTRUCTION_COST_AND_PLACE'));

  win.refresh = (): void => {
    rows = hooks.candidates();
    if (selected >= rows.length) selected = Math.max(0, rows.length - 1);
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, capacity());
  };
  win.onDrag(LIST_SCROLL, (localY): void => {
    const track = win.widgetRect(LIST_SCROLL)?.h ?? panelH;
    pos = S.posFromThumbY(localY, rows.length, capacity(), track);
  });
  win.onClickAt(LIST_ID, (_lx, ly): void => {
    const item = S.rowFromY(ly, 0, ROW_H, pos, rows.length);
    if (item !== null) selected = item;
  });
  win.onClick(FUND_ID, () => {
    const r = rows[selected];
    if (r) hooks.onFund(r.id);
  });

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(LIST_ID);
    if (panel) {
      const [start, end] = S.visibleRange(pos, capacity(), rows.length);
      ctx.save();
      ctx.beginPath();
      ctx.rect(panel.x, panel.y, panel.w, panel.h);
      ctx.clip();
      for (let i = start; i < end; i++) {
        const y = panel.y + (i - start) * ROW_H;
        if (i === selected) drawBevel(ctx, panel.x, y, panel.w, ROW_H, 'lowered', '#243040');
        drawText(ctx, panel.x + 2, y, panel.w - 90, ROW_H, rows[i]!.name, 'left');
        drawText(ctx, panel.x + panel.w - 88, y, 86, ROW_H, hooks.money(rows[i]!.cost), 'right', '#8fa4ba');
      }
      ctx.restore();
    }
    const sb = w.widgetRect(LIST_SCROLL);
    if (sb) {
      const t = S.thumbMetrics(rows.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
    const info = w.widgetRect(INFO_ID);
    if (info) {
      const r = rows[selected];
      const lines = fundInfoLines(
        r ? hooks.specOf(r.id) : undefined, r?.cost ?? 0, hooks.money,
        hooks.climate?.() ?? 'temperate',
      );
      lines.forEach((line, i) => {
        drawText(ctx, info.x + 2, info.y + i * ROW_H, info.w - 4, ROW_H, line, 'left');
      });
    }
  };

  mgr.add(win);
  return win;
}

// ---- found town ---------------------------------------------------------

const SIZE_BASE = 500; // 500..503 → small/medium/large/random
const CITY_ID = 510;
const LAYOUT_BASE = 520; // 520..524
const COST_ID = 530;

export interface FoundTownHooks {
  editor: () => boolean;
  /** `_price[PR_BUILD_TOWN]` — the cost multiplier's base. */
  townPrice: () => number;
  /** Arm the place-town tool with the chosen options. */
  setTool: (kind: string, opts?: Record<string, number>) => void;
  money: (n: number) => string;
  onChange?: (s: FoundTownState) => void;
}

export function openFoundTown(
  mgr: PixWindowManager,
  hooks: FoundTownHooks,
): PixWindow {
  let state = defaultFoundTown();

  const btn = (id: number, text: string, w = 74) =>
    textBtn(id, text, { minWidth: w, minHeight: 18 });

  const build = () => {
    const editor = hooks.editor();
    const sizes = TOWN_SIZE_LABELS.map((lbl, i) =>
      btn(SIZE_BASE + i, `${state.size === i ? '▣ ' : ''}${lbl}`, 74));
    const layouts = TOWN_LAYOUT_LABELS.map((lbl, i) =>
      btn(LAYOUT_BASE + i, `${state.layout === i ? '▣ ' : ''}${lbl}`, 96));
    return vbox(
      [
        label(str('STR_TOWN_SIZE'), { minWidth: 306, minHeight: 14 }),
        hbox(sizes.slice(0, 2), { space: 2 }),
        hbox(sizes.slice(2), { space: 2 }),
        hbox([btn(CITY_ID, `${state.city ? '▣ ' : ''}City`, 152)], { space: 2 }),
        label(str('STR_ROAD_LAYOUT'), { minHeight: 14 }),
        hbox(layouts.slice(0, 3), { space: 2 }),
        hbox(layouts.slice(3), { space: 2 }),
        label(
          `Cost: ${hooks.money(foundTownCost(state, hooks.townPrice()))}` +
          (editor ? '  (free in editor)' : ''),
          { minHeight: 14, id: COST_ID },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), { title: str('STR_FOUND_TOWN'), persistKey: 'foundtown' });

  const apply = (): void => {
    win.applyContent(build());
    wire();
    hooks.onChange?.(state);
    hooks.setTool('place_town', {
      size: state.size, city: state.city ? 1 : 0, layout: state.layout,
    });
  };

  function wire(): void {
    TOWN_SIZE_LABELS.forEach((lbl, i) => {
      const available = sizeAvailable(i as TownSize, hooks.editor());
      win.setTooltip(SIZE_BASE + i, available
        ? `Found a ${lbl.toLowerCase()} town`
        : 'A large town can only be founded in the scenario editor');
      win.onClick(SIZE_BASE + i, () => {
        if (!sizeAvailable(i as TownSize, hooks.editor())) return;
        state = { ...state, size: i as TownSize };
        apply();
      });
    });
    win.setTooltip(CITY_ID, str('STR_FOUND_A_CITY_GROWS_FASTER_AND'));
    win.onClick(CITY_ID, () => { state = { ...state, city: !state.city }; apply(); });
    TOWN_LAYOUT_LABELS.forEach((lbl, i) => {
      win.setTooltip(LAYOUT_BASE + i, `${lbl} road layout`);
      win.onClick(LAYOUT_BASE + i, () => {
        state = { ...state, layout: i as TownLayout };
        apply();
      });
    });
  }
  wire();

  hooks.setTool('place_town', {
    size: state.size, city: state.city ? 1 : 0, layout: state.layout,
  });
  hooks.onChange?.(state);

  mgr.add(win);
  return win;
}
