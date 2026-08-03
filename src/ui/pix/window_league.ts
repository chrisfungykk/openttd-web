/**
 * League table (P3, spec 63 §4) — `league_gui.cpp`.
 *
 * A table selector over the script-created tables, and the selected one's rows
 * highest rating first. The score column is the script's own string, so a table
 * can show "£1.2M" while sorting on the raw number.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { LeagueRow } from '../gs_windows';

const PREV = 1;
const NEXT = 2;
const ROW_BASE = 100;

const RANK_W = 34;
const TEXT_W = 240;
const SCORE_W = 96;

export interface LeagueHooks {
  tables: () => { id: number; title: string }[];
  rows: (table: number) => LeagueRow[];
  /** Header and footer text the script set for a table. */
  chrome: (table: number) => { header: string; footer: string };
  /** A clickable row was activated. */
  follow: (table: number, rank: number) => void;
}

export function openLeague(mgr: PixWindowManager, hooks: LeagueHooks): PixWindow {
  let index = 0;

  const build = () => {
    const tables = hooks.tables();
    if (index >= tables.length) index = Math.max(0, tables.length - 1);
    const table = tables[index];
    const rows = table ? hooks.rows(table.id) : [];
    const chrome = table ? hooks.chrome(table.id) : { header: '', footer: '' };

    const rowWidgets = rows.map((r, i) => hbox([
      label(String(r.rank), { minWidth: RANK_W, minHeight: 16 }),
      r.clickable
        ? textBtn(ROW_BASE + i, r.text, { minWidth: TEXT_W, minHeight: 16 })
        : label(r.text, { minWidth: TEXT_W, minHeight: 16 }),
      label(r.score, { minWidth: SCORE_W, minHeight: 16 }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        textBtn(PREV, index > 0 ? '‹' : '·', { minWidth: 22, minHeight: 18 }),
        label(table ? table.title : 'No league tables', { minWidth: TEXT_W, minHeight: 18 }),
        textBtn(NEXT, index < tables.length - 1 ? '›' : '·', { minWidth: 22, minHeight: 18 }),
      ], { space: 2 }),
      ...(chrome.header !== ''
        ? [label(chrome.header, { minWidth: RANK_W + TEXT_W + SCORE_W, minHeight: 14 })]
        : []),
      ...(rowWidgets.length > 0
        ? rowWidgets
        : [label(table ? '(no entries)' : '', { minWidth: TEXT_W, minHeight: 16 })]),
      ...(chrome.footer !== ''
        ? [label(chrome.footer, { minWidth: RANK_W + TEXT_W + SCORE_W, minHeight: 14 })]
        : []),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, tables, rows, table };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_LEAGUE_TABLE'), persistKey: 'league' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
  };
  win.refresh = apply;

  function wire(): void {
    win.setTooltip(PREV, str('STR_PREVIOUS_TABLE'));
    win.setTooltip(NEXT, str('STR_NEXT_TABLE'));
    win.onClick(PREV, () => { if (index > 0) { index--; apply(); } });
    win.onClick(NEXT, () => { if (index < current.tables.length - 1) { index++; apply(); } });
    const table = current.table;
    if (!table) return;
    current.rows.forEach((r: LeagueRow, i: number) => {
      if (!r.clickable) return;
      win.onClick(ROW_BASE + i, () => hooks.follow(table.id, r.rank));
    });
  }
  wire();

  mgr.add(win);
  return win;
}
