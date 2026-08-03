/**
 * Industry cargo-chain window (U6, spec 52 §2) — `WID_IC_*`.
 *
 * The five-column producers → industry → customers grid, with the two
 * pulldowns upstream has (industry / cargo) switching which chain is centred.
 * Layout lives in `src/ui/cargo_chain.ts` (pure).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, dropdown, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  industryChainLayout, cargoChainLayout, chainLines, type ChainIndustry,
} from '../cargo_chain';

const IND_DD = 1200;
const CARGO_DD = 1201;
const PANEL_ID = 1202;
const SCROLL_ID = 1203;

const ROW_H = 14;
/**
 * Five columns of `COL_CHARS` at ~7.22px/char in the pix font. Sized so the
 * *fifth* column (customers) is inside the panel — at the first cut the grid
 * was 460px wide and column 4 started past its right edge, so the "Customers"
 * header and every customer industry rendered off-window.
 */
const COL_CHARS = 16;
const WIDTH = Math.ceil(5 * COL_CHARS * 7.22) + 8;
const VISIBLE = 10;

export interface CargoChainHooks {
  /** Every industry type, as the chain model sees it. */
  industries: () => ChainIndustry[];
  /** The cargoes houses produce / accept (`HousesCanSupply` / `CanAccept`). */
  houses: () => { produces: string[]; accepts: string[] };
  /** All cargo ids, for the cargo pulldown. */
  cargoes: () => string[];
}

export function openCargoChain(
  mgr: PixWindowManager,
  hooks: CargoChainHooks,
): PixWindow {
  /** Which chain is centred: an industry id, or a cargo id. */
  let mode: 'industry' | 'cargo' = 'industry';
  let centreId = hooks.industries()[0]?.id ?? '';
  let pos = 0;
  let lines: string[] = [];

  const nameOf = (id: string): string =>
    hooks.industries().find((i) => i.id === id)?.name ?? id;

  const recompute = (): void => {
    const all = hooks.industries();
    const houses = hooks.houses();
    const layout = mode === 'industry'
      ? industryChainLayout(
          all.find((i) => i.id === centreId) ?? { id: '', name: '', accepts: [], produces: [] },
          all, houses,
        )
      : cargoChainLayout(centreId, all, houses);
    lines = chainLines(layout, nameOf, COL_CHARS);
    pos = S.clampScroll(pos, lines.length, capacity());
  };

  const panelH = VISIBLE * ROW_H;
  const capacity = (): number => {
    const p = win.widgetRect(PANEL_ID);
    return p ? Math.max(1, Math.floor(p.h / ROW_H)) : VISIBLE;
  };

  const build = () =>
    vbox(
      [
        spacer({ minWidth: WIDTH, minHeight: 0 }),
        hbox(
          [
            dropdown(IND_DD, mode === 'industry' ? nameOf(centreId) : 'Industry…',
              { minWidth: 200, minHeight: 16 }),
            dropdown(CARGO_DD, mode === 'cargo' ? centreId : 'Cargo…',
              { minWidth: 160, minHeight: 16 }),
          ],
          { space: 2 },
        ),
        hbox(
          [
            inset('', { id: PANEL_ID, minWidth: WIDTH, minHeight: panelH, fill: { x: 1, y: 1 } }),
            scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: str('STR_INDUSTRY_CHAINS'),
    persistKey: 'cargochain',
    resizable: true,
  });

  const rebuild = (): void => {
    recompute();
    win.applyContent(build(), win.postDraw);
    wire();
  };

  win.refresh = (): void => recompute();
  win.onResize = (): void => {
    pos = S.clampScroll(pos, lines.length, capacity());
  };
  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), lines.length, capacity());
  };

  function wire(): void {
    win.setTooltip(IND_DD, str('STR_CENTRE_THE_CHAIN_ON_AN_INDUSTRY'));
    win.setTooltip(CARGO_DD, str('STR_CENTRE_THE_CHAIN_ON_A_CARGO'));
    win.onDropdown(IND_DD, () => {
      const all = hooks.industries();
      return {
        items: all.map((i) => ({ label: i.name, value: i.id })),
        selected: mode === 'industry' ? all.findIndex((i) => i.id === centreId) : -1,
        onSelect: (value) => { mode = 'industry'; centreId = String(value); rebuild(); },
      };
    });
    win.onDropdown(CARGO_DD, () => {
      const cargoes = hooks.cargoes();
      return {
        items: cargoes.map((c) => ({ label: c, value: c })),
        selected: mode === 'cargo' ? cargoes.indexOf(centreId) : -1,
        onSelect: (value) => { mode = 'cargo'; centreId = String(value); rebuild(); },
      };
    });
    win.onDrag(SCROLL_ID, (localY): void => {
      const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
      pos = S.posFromThumbY(localY, lines.length, capacity(), track);
    });
  }
  wire();
  recompute();

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (panel) {
      const [start, end] = S.visibleRange(pos, capacity(), lines.length);
      ctx.save();
      ctx.beginPath();
      ctx.rect(panel.x, panel.y, panel.w, panel.h);
      ctx.clip();
      for (let i = start; i < end; i++) {
        drawText(
          ctx, panel.x + 2, panel.y + (i - start) * ROW_H, panel.w - 4, ROW_H,
          lines[i]!, 'left', i === 0 ? '#cfe0ee' : undefined,
        );
      }
      ctx.restore();
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(lines.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  mgr.add(win);
  return win;
}
