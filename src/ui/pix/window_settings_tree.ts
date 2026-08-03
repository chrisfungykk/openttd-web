/**
 * Settings tree window (U5, spec 51 §1-§3) — `WID_GS_*`.
 *
 * A restrict-mode pulldown, a search box, and the folded page tree over the
 * filtered settings (settings_gui.cpp:365-369, :1466-1480, :1560-1590). All
 * filtering lives in `src/ui/settings_tree.ts` (pure).
 *
 * The search box is driven by the *keyboard* rather than a text widget the pix
 * engine does not have: while the window holds search focus the app routes
 * printable keys here (the same arrangement the command palette uses).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, textBtn, dropdown, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  filterSettings, groupByPage, settingsLines, toggleFold,
  RESTRICT_LABELS, RestrictionMode, type SettingEntry, type SettingsLine,
} from '../settings_tree';

const RESTRICT_ID = 1000;
const SEARCH_ID = 1001;
const CLEAR_ID = 1002;
const LIST_ID = 1003;
const SCROLL_ID = 1004;

const ROW_H = 14;
const WIDTH = 360;
const VISIBLE = 14;

export interface SettingsTreeHooks {
  /** The settings, re-read on refresh so live values show. */
  entries: () => SettingEntry[];
  /** Toggle / cycle a setting by key. */
  onActivate: (key: string) => void;
  /** Search focus changed — the app routes typing here while true. */
  onSearchFocus?: (on: boolean) => void;
}

export function openSettingsTree(
  mgr: PixWindowManager,
  hooks: SettingsTreeHooks,
): PixWindow {
  let mode: RestrictionMode = RestrictionMode.All;
  let query = '';
  let folded = new Set<string>();
  let searchFocused = false;
  let pos = 0;
  let lines: SettingsLine[] = [];

  const recompute = (): void => {
    lines = settingsLines(
      groupByPage(filterSettings(hooks.entries(), query, mode)),
      folded,
    );
    pos = S.clampScroll(pos, lines.length, capacity());
  };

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
            dropdown(RESTRICT_ID, RESTRICT_LABELS[mode] ?? '', { minWidth: 150, minHeight: 16 }),
            textBtn(SEARCH_ID, query === ''
              ? (searchFocused ? 'Type to search…' : 'Search')
              : `“${query}”`, { minWidth: 170, minHeight: 16 }),
            textBtn(CLEAR_ID, '×', { minWidth: 22, minHeight: 16 }),
          ],
          { space: 2 },
        ),
        hbox(
          [
            inset('', { id: LIST_ID, minWidth: WIDTH, minHeight: panelH, fill: { x: 1, y: 1 } }),
            scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: str('STR_SETTINGS'),
    persistKey: 'settingstree',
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
    win.setTooltip(RESTRICT_ID, str('STR_SHOW_ONLY_SETTINGS_IN_THIS_CATEGORY'));
    win.setTooltip(SEARCH_ID, str('STR_CLICK_THEN_TYPE_TO_FILTER_BY'));
    win.setTooltip(CLEAR_ID, str('STR_CLEAR_THE_SEARCH'));
    win.setTooltip(LIST_ID, str('STR_CLICK_A_PAGE_TO_FOLD_IT'));

    win.onDropdown(RESTRICT_ID, () => ({
      items: RESTRICT_LABELS.map((l, i) => ({ label: l, value: i })),
      selected: mode,
      onSelect: (value) => { mode = Number(value) as RestrictionMode; rebuild(); },
    }));
    win.onClick(SEARCH_ID, () => {
      searchFocused = !searchFocused;
      hooks.onSearchFocus?.(searchFocused);
      rebuild();
    });
    win.onClick(CLEAR_ID, () => { query = ''; rebuild(); });
    win.onDrag(SCROLL_ID, (localY): void => {
      const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
      pos = S.posFromThumbY(localY, lines.length, capacity(), track);
    });
    win.onClickAt(LIST_ID, (_lx, ly): void => {
      const idx = S.rowFromY(ly, 0, ROW_H, pos, lines.length);
      if (idx === null) return;
      const line = lines[idx]!;
      if (line.kind === 'page' && line.page) {
        folded = toggleFold(folded, line.page);
        rebuild();
      } else if (line.key) {
        hooks.onActivate(line.key);
        // The command lands next tick; the day-boundary refresh picks it up.
      }
    });
  }
  wire();
  recompute();

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(LIST_ID);
    if (panel) {
      if (lines.length === 0) {
        drawText(ctx, panel.x + 2, panel.y, panel.w - 4, ROW_H,
          '(no setting matches)', 'left', '#8fa4ba');
      } else {
        const [start, end] = S.visibleRange(pos, capacity(), lines.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(panel.x, panel.y, panel.w, panel.h);
        ctx.clip();
        for (let i = start; i < end; i++) {
          const line = lines[i]!;
          const y = panel.y + (i - start) * ROW_H;
          drawText(
            ctx, panel.x + 2, y, panel.w - 4, ROW_H, line.text, 'left',
            line.kind === 'page' ? '#cfe0ee' : undefined,
          );
        }
        ctx.restore();
      }
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(lines.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  /** The app feeds printable keys here while the search box has focus. */
  const typeKey = (key: string): void => {
    if (!searchFocused) return;
    if (key === 'Backspace') query = query.slice(0, -1);
    else if (key === 'Escape') { searchFocused = false; hooks.onSearchFocus?.(false); }
    else if (key.length === 1) query += key;
    else return;
    rebuild();
  };
  (win as unknown as Record<string, unknown>)['typeKey'] = typeKey;
  (win as unknown as Record<string, unknown>)['searchFocused'] = (): boolean => searchFocused;

  mgr.add(win);
  return win;
}
