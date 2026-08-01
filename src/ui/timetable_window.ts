/**
 * Timetable window model (S5, spec 59 §9) — pure.
 *
 * `TimetableWindow` (timetable_gui.cpp): the alternating "Travel for" /
 * "Stay for" rows, the estimated-vs-timetabled rendering, the
 * arrival/departure column and the summary line.
 */

import {
  arrivalDepartureTable, timetableDuration, totalDuration, isCompleteTimetable,
  TICKS_PER_SECOND, NO_SPEED_LIMIT, type TtLeg,
} from '../sim/timetable_edit';
import { DAY_TICKS } from '../sim/tick';

/** One rendered row. Each order contributes a travel row then a wait row. */
export interface TimetableRow {
  /** Index of the order this row belongs to. */
  order: number;
  kind: 'travel' | 'wait';
  /** "Travel for 3s" / "Stay for 10s (estimated)". */
  text: string;
  /**
   * False when the time was measured rather than intended — upstream renders
   * these with the `_ESTIMATED` string variants.
   */
  timetabled: boolean;
  /** Scheduled arrival/departure in ticks from now, or null when unknown. */
  scheduled: number | null;
}

/**
 * Ticks as the GUI shows them. Upstream's unit is configurable; we render
 * seconds, since `TICKS_PER_SECOND` is what autofill rounds to, and fall back to
 * days once a leg is longer than one.
 */
export function formatTicks(ticks: number): string {
  if (ticks <= 0) return '—';
  if (ticks >= DAY_TICKS) {
    const days = ticks / DAY_TICKS;
    return `${days % 1 === 0 ? days : days.toFixed(1)} days`;
  }
  const secs = ticks / TICKS_PER_SECOND;
  return `${secs % 1 === 0 ? secs : secs.toFixed(1)}s`;
}

/** The rows for one vehicle's timetable. */
export function timetableRows(
  legs: readonly TtLeg[], currentOrder: number, travelling: boolean,
  stopNames: readonly string[] = [],
): TimetableRow[] {
  const table = arrivalDepartureTable(legs, currentOrder, travelling);
  const rows: TimetableRow[] = [];
  legs.forEach((leg, i) => {
    const where = stopNames[i] !== undefined ? ` ${stopNames[i]}` : ` #${i + 1}`;
    const speed = leg.maxSpeed !== NO_SPEED_LIMIT ? ` at most ${leg.maxSpeed} km/h` : '';
    rows.push({
      order: i,
      kind: 'travel',
      text: `Travel to${where} for ${formatTicks(leg.travelTime)}${speed}`,
      timetabled: leg.travelTimetabled,
      scheduled: table[i]?.arrival ?? null,
    });
    rows.push({
      order: i,
      kind: 'wait',
      text: `Stay for ${formatTicks(leg.waitTime)}`,
      timetabled: leg.waitTimetabled,
      scheduled: table[i]?.departure ?? null,
    });
  });
  return rows;
}

/** The summary lines under the list (`WID_VT_SUMMARY_PANEL`). */
export function timetableSummary(
  legs: readonly TtLeg[], lateness: number, autofill: boolean,
): string[] {
  const complete = isCompleteTimetable(legs);
  const out: string[] = [];
  out.push(complete
    ? `Timetable will take ${formatTicks(timetableDuration(legs))} to complete`
    : `Timetable is incomplete (${formatTicks(totalDuration(legs))} measured)`);
  if (lateness === 0) out.push('This vehicle is running on time');
  else if (lateness > 0) out.push(`This vehicle is running ${formatTicks(lateness)} late`);
  else out.push(`This vehicle is running ${formatTicks(-lateness)} early`);
  if (autofill) out.push('Autofilling — times are being measured');
  return out;
}

/** Which buttons are enabled for the selected row (`timetable_gui.cpp` `OnPaint`). */
export interface TimetableButtons {
  changeTime: boolean;
  clearTime: boolean;
  changeSpeed: boolean;
  clearSpeed: boolean;
  resetLateness: boolean;
}

/**
 * Speed applies to a travel row only, and never on aircraft; clearing is
 * offered only where there is something to clear.
 */
export function timetableButtons(
  legs: readonly TtLeg[], selected: number | null, isAircraft: boolean, started: boolean,
): TimetableButtons {
  const row = selected === null ? null : Math.trunc(selected / 2);
  const isTravel = selected !== null && selected % 2 === 0;
  const leg = row === null ? undefined : legs[row];
  const has = leg !== undefined;
  const time = !has ? 0 : isTravel ? leg.travelTime : leg.waitTime;
  return {
    changeTime: has && (isTravel || !leg.noDestination),
    clearTime: has && time > 0,
    changeSpeed: has && isTravel && !isAircraft && !leg.conditional,
    clearSpeed: has && isTravel && !isAircraft && leg.maxSpeed !== NO_SPEED_LIMIT,
    resetLateness: started,
  };
}

/** Row index → `(order, mtf-is-wait)`, the inverse of `timetableRows`' pairing. */
export function rowToOrder(row: number): { order: number; wait: boolean } {
  return { order: Math.trunc(row / 2), wait: row % 2 === 1 };
}

/**
 * Re-exported so the pix window needs only this module — `src/ui/pix` is
 * presentation-only and may not reach into `src/sim` internals (lint-enforced).
 */
export { NO_SPEED_LIMIT, TICKS_PER_SECOND };
export type { TtLeg };
