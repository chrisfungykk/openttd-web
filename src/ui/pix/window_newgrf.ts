/**
 * NewGRF manager window (P1, spec 61 §5) — `NewGRFWindow` (newgrf_gui.cpp).
 *
 * The ordered list with its status column, move/remove buttons, an add button
 * backed by a file input (a browser has no filesystem scan, so there is no
 * "available GRFs" pane), and the parameter editor for the selected entry.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import { stepParam, type GrfRow, type ParamRow } from '../newgrf_manager';

const ADD = 1;
const MOVE_UP = 2;
const MOVE_DOWN = 3;
const REMOVE = 4;
const APPLY = 5;
const ROW_BASE = 100;
const PARAM_DEC = 200;
const PARAM_INC = 300;

const NAME_W = 220;
const ID_W = 78;
const STATUS_W = 72;

export interface NewGrfHooks {
  rows: () => GrfRow[];
  params: () => ParamRow[];
  buttons: () => { moveUp: boolean; moveDown: boolean; remove: boolean; hasParams: boolean };
  summary: () => string;
  /** Prompt the user for a `.grf` file and add it. */
  add: () => void;
  move: (index: number, delta: number) => void;
  remove: (index: number) => void;
  /** Write a parameter and rebuild the roster. */
  setParam: (paramIndex: number, value: number) => void;
  /** Re-apply the whole list to the sim. */
  apply: () => void;
  /** Report the selection back, so the app can key its param hooks off it. */
  select: (index: number | null) => void;
}

export function openNewGrfManager(
  mgr: PixWindowManager, hooks: NewGrfHooks,
): PixWindow {
  let selected: number | null = null;

  const build = () => {
    const rows = hooks.rows();
    if (selected !== null && selected >= rows.length) selected = rows.length > 0 ? rows.length - 1 : null;
    const btns = hooks.buttons();
    const params = btns.hasParams ? hooks.params() : [];

    const listRows = rows.map((r, i) => hbox([
      textBtn(ROW_BASE + i, `${i === selected ? '▸ ' : '  '}${r.name}`,
        { minWidth: NAME_W, minHeight: 16 }),
      label(r.grfId, { minWidth: ID_W, minHeight: 16 }),
      label(r.statusText, { minWidth: STATUS_W, minHeight: 16 }),
    ], { space: 2 }));

    const paramWidgets = params.map((p, i) => hbox([
      label(p.name, { minWidth: NAME_W - 60, minHeight: 16 }),
      textBtn(PARAM_DEC + i, p.canDecrease ? '‹' : '·', { minWidth: 22, minHeight: 16 }),
      label(p.valueText, { minWidth: 78, minHeight: 16 }),
      textBtn(PARAM_INC + i, p.canIncrease || p.isBool ? '›' : '·', { minWidth: 22, minHeight: 16 }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        label(str('STR_NEWGRF'), { minWidth: NAME_W, minHeight: 14 }),
        label(str('STR_GRF_ID'), { minWidth: ID_W, minHeight: 14 }),
        label(str('STR_STATUS'), { minWidth: STATUS_W, minHeight: 14 }),
      ], { space: 2 }),
      ...(listRows.length > 0
        ? listRows
        : [label(str('STR_NO_NEWGRFS_LOADED'), { minWidth: NAME_W, minHeight: 16 })]),
      label(hooks.summary(), { minWidth: NAME_W + ID_W + STATUS_W, minHeight: 14 }),
      hbox([
        textBtn(ADD, str('STR_ADD_FILE'), { minWidth: 84, minHeight: 20 }),
        textBtn(MOVE_UP, btns.moveUp ? 'Move up' : '·Move up', { minWidth: 78, minHeight: 20 }),
        textBtn(MOVE_DOWN, btns.moveDown ? 'Move down' : '·Move down', { minWidth: 92, minHeight: 20 }),
        textBtn(REMOVE, btns.remove ? 'Remove' : '·Remove', { minWidth: 78, minHeight: 20 }),
        textBtn(APPLY, str('STR_APPLY'), { minWidth: 66, minHeight: 20 }),
      ], { space: 2 }),
      ...(paramWidgets.length > 0
        ? [label(str('STR_PARAMETERS'), { minWidth: NAME_W, minHeight: 14 }), ...paramWidgets]
        : []),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, rows, params, btns };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_NEWGRF_SETTINGS'), persistKey: 'newgrf' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
  };
  win.refresh = apply;

  function wire(): void {
    current.rows.forEach((r: GrfRow, i: number) => {
      win.setTooltip(ROW_BASE + i, `${r.name} (${r.grfId}) — ${r.statusText}`);
      win.onClick(ROW_BASE + i, () => { selected = i; hooks.select(i); apply(); });
    });
    win.setTooltip(ADD, str('STR_LOAD_A_GRF_FILE_FROM_YOUR'));
    win.setTooltip(APPLY, str('STR_REAPPLY_THE_WHOLE_LIST_TO_THE'));
    win.onClick(ADD, () => hooks.add());
    win.onClick(MOVE_UP, () => {
      if (selected === null || !current.btns.moveUp) return;
      hooks.move(selected, -1);
      selected -= 1;
      hooks.select(selected);
      apply();
    });
    win.onClick(MOVE_DOWN, () => {
      if (selected === null || !current.btns.moveDown) return;
      hooks.move(selected, +1);
      selected += 1;
      hooks.select(selected);
      apply();
    });
    win.onClick(REMOVE, () => {
      if (selected === null || !current.btns.remove) return;
      hooks.remove(selected);
      selected = null;
      hooks.select(null);
      apply();
    });
    win.onClick(APPLY, () => { hooks.apply(); apply(); });

    current.params.forEach((p: ParamRow, i: number) => {
      win.setTooltip(PARAM_DEC + i, p.desc !== '' ? p.desc : p.name);
      win.setTooltip(PARAM_INC + i, p.desc !== '' ? p.desc : p.name);
      win.onClick(PARAM_DEC + i, () => { hooks.setParam(p.index, stepParam(p, -1)); apply(); });
      win.onClick(PARAM_INC + i, () => { hooks.setParam(p.index, stepParam(p, +1)); apply(); });
    });
  }
  wire();

  mgr.add(win);
  return win;
}
