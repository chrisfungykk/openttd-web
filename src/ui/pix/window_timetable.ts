/**
 * Vehicle timetable window (S5, spec 59 §9) — `WC_VEHICLE_TIMETABLE`
 * (`WID_VT_*`, timetable_gui.cpp).
 *
 * Alternating "Travel for" / "Stay for" rows with the scheduled
 * arrival/departure column, over the change/clear/autofill/start/on-time
 * buttons. Estimated times are marked, because a measured time and a
 * timetabled one are the same number but not the same promise.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, panel } from './widget';
import {
  timetableRows, timetableSummary, timetableButtons, rowToOrder, formatTicks,
  NO_SPEED_LIMIT, TICKS_PER_SECOND,
  type TimetableRow, type TtLeg,
} from '../timetable_window';

const LIST = 1;
const CHANGE_TIME = 10;
const CLEAR_TIME = 11;
const CHANGE_SPEED = 12;
const CLEAR_SPEED = 13;
const RESET_LATENESS = 14;
const AUTOFILL = 15;
const START_DATE = 16;
const ROW_BASE = 100;

const ROW_H = 14;
const NAME_W = 300;
const SCHED_W = 96;

export interface TimetableData {
  legs: TtLeg[];
  currentOrder: number;
  travelling: boolean;
  stopNames: string[];
  lateness: number;
  autofill: boolean;
  started: boolean;
  isAircraft: boolean;
}

export interface TimetableHooks {
  data: () => TimetableData;
  /** `change_timetable` with the given mtf and value. */
  setTime: (order: number, wait: boolean, ticks: number) => void;
  setSpeed: (order: number, kmh: number) => void;
  resetLateness: () => void;
  toggleAutofill: (on: boolean) => void;
  setStart: (tick: number) => void;
}

export function openTimetable(
  mgr: PixWindowManager, hooks: TimetableHooks,
): PixWindow {
  let selected: number | null = null;

  const build = () => {
    const d = hooks.data();
    const rows = timetableRows(d.legs, d.currentOrder, d.travelling, d.stopNames);
    const btns = timetableButtons(d.legs, selected, d.isAircraft, d.started);

    const rowWidgets = rows.map((r, i) => hbox([
      textBtn(ROW_BASE + i, `${i === selected ? '▸ ' : '  '}${r.text}${r.timetabled ? '' : ' (est.)'}`,
        { minWidth: NAME_W, minHeight: ROW_H }),
      label(r.scheduled === null ? '—' : formatTicks(r.scheduled), { minWidth: SCHED_W, minHeight: ROW_H }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        label(str('STR_TIMETABLE'), { minWidth: NAME_W, minHeight: 14 }),
        label(str('STR_SCHEDULED'), { minWidth: SCHED_W, minHeight: 14 }),
      ], { space: 2 }),
      ...(rowWidgets.length > 0 ? rowWidgets : [label(str('STR_NO_ORDERS'), { minWidth: NAME_W, minHeight: ROW_H })]),
      panel({ id: LIST, minWidth: NAME_W + SCHED_W, minHeight: 2 }),
      ...timetableSummary(d.legs, d.lateness, d.autofill)
        .map((s) => label(s, { minWidth: NAME_W, minHeight: 14 })),
      hbox([
        textBtn(CHANGE_TIME, btns.changeTime ? 'Change time' : '·Change time', { minWidth: 96, minHeight: 18 }),
        textBtn(CLEAR_TIME, btns.clearTime ? 'Clear time' : '·Clear time', { minWidth: 88, minHeight: 18 }),
        textBtn(CHANGE_SPEED, btns.changeSpeed ? 'Change speed' : '·Change speed', { minWidth: 100, minHeight: 18 }),
        textBtn(CLEAR_SPEED, btns.clearSpeed ? 'Clear speed' : '·Clear speed', { minWidth: 96, minHeight: 18 }),
      ], { space: 2 }),
      hbox([
        textBtn(RESET_LATENESS, str('STR_RESET_LATENESS'), { minWidth: 108, minHeight: 18 }),
        textBtn(AUTOFILL, d.autofill ? '▣ Autofill' : 'Autofill', { minWidth: 88, minHeight: 18 }),
        textBtn(START_DATE, str('STR_START_DATE'), { minWidth: 88, minHeight: 18 }),
      ], { space: 2 }),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, rows, btns };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_TIMETABLE'), persistKey: 'timetable' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
  };
  win.refresh = apply;

  /** The step a change button applies — one GUI second, as autofill rounds to. */
  const STEP = TICKS_PER_SECOND;

  function wire(): void {
    current.rows.forEach((r: TimetableRow, i: number) => {
      win.onClick(ROW_BASE + i, () => { selected = i; apply(); });
      win.setTooltip(ROW_BASE + i, r.timetabled ? 'Timetabled' : 'Estimated from the last run');
    });
    win.setTooltip(CHANGE_TIME, str('STR_ADD_A_SECOND_TO_THE_SELECTED'));
    win.setTooltip(CLEAR_TIME, str('STR_CLEAR_THE_SELECTED_LEGS_TIME'));
    win.setTooltip(AUTOFILL, str('STR_FILL_THE_TIMETABLE_FROM_THE_TIMES'));
    win.setTooltip(RESET_LATENESS, str('STR_DECLARE_THIS_VEHICLE_ON_TIME'));
    win.onClick(CHANGE_TIME, () => {
      if (selected === null || !current.btns.changeTime) return;
      const { order, wait } = rowToOrder(selected);
      const d = hooks.data();
      const leg = d.legs[order];
      if (!leg) return;
      hooks.setTime(order, wait, (wait ? leg.waitTime : leg.travelTime) + STEP);
      apply();
    });
    win.onClick(CLEAR_TIME, () => {
      if (selected === null || !current.btns.clearTime) return;
      const { order, wait } = rowToOrder(selected);
      hooks.setTime(order, wait, 0);
      apply();
    });
    win.onClick(CHANGE_SPEED, () => {
      if (selected === null || !current.btns.changeSpeed) return;
      const { order } = rowToOrder(selected);
      const leg = hooks.data().legs[order];
      if (!leg) return;
      // Step down from "no limit" to a sane first value, else halve.
      const cur = leg.maxSpeed === NO_SPEED_LIMIT ? 160 : Math.max(8, leg.maxSpeed >> 1);
      hooks.setSpeed(order, cur);
      apply();
    });
    win.onClick(CLEAR_SPEED, () => {
      if (selected === null || !current.btns.clearSpeed) return;
      hooks.setSpeed(rowToOrder(selected).order, 0); // 0 = clear (spec 59 §1)
      apply();
    });
    win.onClick(RESET_LATENESS, () => { hooks.resetLateness(); apply(); });
    win.onClick(AUTOFILL, () => { hooks.toggleAutofill(!hooks.data().autofill); apply(); });
    win.onClick(START_DATE, () => { hooks.setStart(0); apply(); });
  }
  wire();

  mgr.add(win);
  return win;
}
