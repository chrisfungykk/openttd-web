/**
 * Buy-vehicle window (U4, spec 50 §1-§3) — `WID_BV_*`.
 *
 * The engine list with a sort-criteria pulldown + ascending toggle, a cargo
 * filter, the show-hidden toggle, the purchase-info panel and the
 * Build / Hide / Rename button row (build_vehicle_gui.cpp:88-101).
 *
 * All ranking + panel text lives in `src/ui/engine_list.ts` (pure); this file
 * is layout, scrolling and click routing.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, textBtn, dropdown, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  sortEngines, filterEngines, cargoFilterOptions, engineListLine, purchaseInfoLines,
  sortCriteriaFor, loadHiddenEngines, saveHiddenEngines, toggleHidden,
  ENGINE_SORT_NAMES, EngineSort, CF_ANY, VehType, type EngineRow,
} from '../engine_list';

const ORDER_ID = 900;
const SORT_ID = 901;
const CARGO_ID = 902;
const HIDDEN_ID = 903;
const LIST_ID = 904;
const SCROLL_ID = 905;
const PANEL_ID = 906;
const BUILD_ID = 907;
const HIDE_ID = 908;
const RENAME_ID = 909;

const ROW_H = 14;
const WIDTH = 340;
const VISIBLE = 10;
const PANEL_ROWS = 8;

export interface BuildVehicleHooks {
  type: VehType;
  title: string;
  /** The full roster, re-read on refresh so newly-available engines appear. */
  engines: () => EngineRow[];
  /** Buy the selected engine. */
  onBuild: (id: number) => void;
  money: (n: number) => string;
}

export function openBuildVehicle(
  mgr: PixWindowManager,
  hooks: BuildVehicleHooks,
): PixWindow {
  const criteria = sortCriteriaFor(hooks.type);
  let sort: EngineSort = criteria[0]!;
  let ascending = true;
  let cargo = CF_ANY;
  let hidden = loadHiddenEngines();
  let showHidden = false;
  let selected = 0;
  let pos = 0;

  const visibleRows = (): EngineRow[] =>
    sortEngines(filterEngines(hooks.engines(), cargo, hidden, showHidden), sort, ascending);
  let rows = visibleRows();

  const panelH = VISIBLE * ROW_H;
  const capacity = (): number => {
    const p = win.widgetRect(LIST_ID);
    return p ? Math.max(1, Math.floor(p.h / ROW_H)) : VISIBLE;
  };

  const build = () =>
    vbox(
      [
        spacer({ minWidth: WIDTH, minHeight: 0 }),
        hbox(
          [
            textBtn(ORDER_ID, ascending ? '▲' : '▼', { minWidth: 22, minHeight: 16 }),
            dropdown(SORT_ID, ENGINE_SORT_NAMES[sort] ?? '', { minWidth: 150, minHeight: 16 }),
            dropdown(CARGO_ID, cargo === CF_ANY ? 'All cargo' : cargo, { minWidth: 120, minHeight: 16 }),
          ],
          { space: 2 },
        ),
        hbox(
          [textBtn(HIDDEN_ID, showHidden ? '▣ Show hidden' : 'Show hidden', { minWidth: 150, minHeight: 16 })],
          { space: 2 },
        ),
        hbox(
          [
            inset('', { id: LIST_ID, minWidth: WIDTH, minHeight: panelH, fill: { x: 1, y: 1 } }),
            scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
        inset('', { id: PANEL_ID, minWidth: WIDTH, minHeight: PANEL_ROWS * ROW_H }),
        hbox(
          [
            textBtn(BUILD_ID, str('STR_BUILD'), { minWidth: 116, minHeight: 18 }),
            textBtn(HIDE_ID, str('STR_HIDE'), { minWidth: 116, minHeight: 18 }),
            textBtn(RENAME_ID, str('STR_BUTTON_RENAME'), { minWidth: 116, minHeight: 18 }),
          ],
          { space: 2 },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: hooks.title,
    persistKey: `buildvehicle:${hooks.type}`,
    resizable: true,
  });

  const rebuild = (): void => {
    rows = visibleRows();
    if (selected >= rows.length) selected = Math.max(0, rows.length - 1);
    pos = S.clampScroll(pos, rows.length, capacity());
    win.applyContent(build(), win.postDraw);
    wire();
  };

  win.refresh = (): void => {
    rows = visibleRows();
    if (selected >= rows.length) selected = Math.max(0, rows.length - 1);
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onResize = (): void => {
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, capacity());
  };

  function wire(): void {
    win.setTooltip(ORDER_ID, str('STR_SORT_ORDER_TOOLTIP'));
    win.setTooltip(SORT_ID, str('STR_SORT_THE_ENGINE_LIST_BY'));
    win.setTooltip(CARGO_ID, str('STR_SHOW_ONLY_ENGINES_CARRYING_THIS_CARGO'));
    win.setTooltip(HIDDEN_ID, str('STR_INCLUDE_ENGINES_YOU_HAVE_HIDDEN'));
    win.setTooltip(LIST_ID, str('STR_CLICK_AN_ENGINE_TO_SEE_ITS'));
    win.setTooltip(BUILD_ID, str('STR_BUY_THE_SELECTED_ENGINE'));
    win.setTooltip(HIDE_ID, str('STR_HIDE_THE_SELECTED_ENGINE_FROM_THIS'));
    win.setTooltip(RENAME_ID, str('STR_RENAME_ENGINE_TOOLTIP'));

    win.onDrag(SCROLL_ID, (localY): void => {
      const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
      pos = S.posFromThumbY(localY, rows.length, capacity(), track);
    });
    win.onClickAt(LIST_ID, (_lx, ly): void => {
      const item = S.rowFromY(ly, 0, ROW_H, pos, rows.length);
      if (item !== null) selected = item;
    });
    win.onClick(ORDER_ID, () => { ascending = !ascending; rebuild(); });
    win.onDropdown(SORT_ID, () => ({
      items: criteria.map((c) => ({ label: ENGINE_SORT_NAMES[c] ?? '', value: c })),
      selected: criteria.indexOf(sort),
      onSelect: (value) => { sort = value as EngineSort; rebuild(); },
    }));
    win.onDropdown(CARGO_ID, () => {
      const opts = cargoFilterOptions(hooks.engines());
      return {
        items: opts,
        selected: opts.findIndex((o) => o.value === cargo),
        onSelect: (value) => { cargo = String(value); rebuild(); },
      };
    });
    win.onClick(HIDDEN_ID, () => { showHidden = !showHidden; rebuild(); });
    win.onClick(BUILD_ID, () => {
      const e = rows[selected];
      if (e) hooks.onBuild(e.id);
    });
    win.onClick(HIDE_ID, () => {
      const e = rows[selected];
      if (!e) return;
      hidden = toggleHidden(hidden, e.id);
      saveHiddenEngines(hidden);
      rebuild();
    });
    // Rename needs a text-entry widget the pix engine lacks (spec 50 §6).
  }
  wire();

  win.postDraw = (ctx, w): void => {
    const list = w.widgetRect(LIST_ID);
    if (list) {
      if (rows.length === 0) {
        drawText(ctx, list.x + 2, list.y, list.w - 4, ROW_H, '(no engine matches)', 'left', '#8fa4ba');
      } else {
        const [start, end] = S.visibleRange(pos, capacity(), rows.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(list.x, list.y, list.w, list.h);
        ctx.clip();
        for (let i = start; i < end; i++) {
          const y = list.y + (i - start) * ROW_H;
          if (i === selected) drawBevel(ctx, list.x, y, list.w, ROW_H, 'lowered', '#243040');
          const e = rows[i]!;
          const dim = hidden.has(e.id) ? '#6d8096' : undefined;
          drawText(
            ctx, list.x + 2, y, list.w - 4, ROW_H,
            engineListLine(e, sort, hooks.money), 'left', dim,
          );
        }
        ctx.restore();
      }
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(rows.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
    const panel = w.widgetRect(PANEL_ID);
    if (panel) {
      const e = rows[selected];
      const lines = e
        ? purchaseInfoLines(e, hooks.type, hooks.money)
        : ['(select an engine)'];
      lines.forEach((line, i) => {
        drawText(ctx, panel.x + 2, panel.y + i * ROW_H, panel.w - 4, ROW_H, line, 'left');
      });
    }
  };

  mgr.add(win);
  return win;
}
