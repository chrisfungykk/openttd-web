/**
 * Timetable editing (S5, spec 59) — pure, integer-only.
 *
 * The timetable *engine* landed in P11e/V1 (`timetable.ts`, and the train
 * manager's own copy): times get set by the vehicle actually running the leg.
 * What was missing is any way to *edit* one. This is the five edit commands
 * (`timetable_cmd.cpp:121-450`) plus the autofill measurement rule
 * (`:452-575`), over a leg shape both the train orders and the stops-based
 * vehicles can present.
 */

/** `MILLISECONDS_PER_TICK` (gfx_type.h:370). */
export const MILLISECONDS_PER_TICK = 27;

/**
 * `TICKS_PER_SECOND` (timer_game_tick.h:76) — `1000 / MILLISECONDS_PER_TICK`,
 * integer division, so 37. Autofill rounds measured times up to a whole number
 * of these so the GUI never shows a ragged figure.
 */
export const TICKS_PER_SECOND = Math.trunc(1000 / MILLISECONDS_PER_TICK);

/** `ModifyTimetableFlags` (order_type.h:186-191). */
export enum Mtf { WaitTime = 0, TravelTime = 1, TravelSpeed = 2 }
export const MTF_END = 3;

/** `UINT16_MAX` — "no speed limit" (timetable_cmd.cpp:159). */
export const NO_SPEED_LIMIT = 0xffff;

/** `MAX_TIMETABLE_START_YEARS` (timetable.h:18). */
export const MAX_TIMETABLE_START_YEARS = 15;

/** `EconomyTime::DAYS_IN_LEAP_YEAR`. */
export const DAYS_IN_LEAP_YEAR = 366;

/**
 * `DateAtStartOfYear` (timer/timer_game_common.h:88-95) — days from year 0 to
 * the first day of `year`, counting Gregorian leap years. The "15 years ahead"
 * limit is measured with this, so it is 5479 days, not `15 * 366`.
 */
export function dateAtStartOfYear(year: number): number {
  const leaps = year === 0
    ? 0
    : Math.trunc((year - 1) / 4) - Math.trunc((year - 1) / 100) + Math.trunc((year - 1) / 400) + 1;
  return 365 * year + leaps;
}

/**
 * One timetable leg, as both order models can present it.
 *
 * The *time* and the *timetabled flag* are separate, and that separation is the
 * whole feature: a 40-tick leg the vehicle measured and a 40-tick leg the
 * player asked for are the same number but not the same thing. Autofill may
 * overwrite the former and (without `preserveWaitTime`) the latter, and only
 * flagged legs count toward the timetabled duration.
 */
export interface TtLeg {
  waitTime: number;
  travelTime: number;
  waitTimetabled: boolean;
  travelTimetabled: boolean;
  /** Per-leg speed cap; `NO_SPEED_LIMIT` = none. */
  maxSpeed: number;
  /** True for an order that only passes through — a wait cannot be set here. */
  noDestination?: boolean;
  /** True for `OT_CONDITIONAL` (we have these on trains only). */
  conditional?: boolean;
}

export function emptyLeg(): TtLeg {
  return {
    waitTime: 0, travelTime: 0,
    waitTimetabled: false, travelTimetabled: false,
    maxSpeed: NO_SPEED_LIMIT,
  };
}

/** `GetTimetabledWait()` — the wait time, but only when it was intended. */
export function timetabledWait(l: TtLeg): number {
  return l.waitTimetabled ? l.waitTime : 0;
}
/** `GetTimetabledTravel()`. */
export function timetabledTravel(l: TtLeg): number {
  return l.travelTimetabled ? l.travelTime : 0;
}

/**
 * `UpdateTotalDuration` / `UpdateTimetableDuration` (:87-88) as reads rather
 * than running sums: what a lap really takes, versus what was asked for.
 */
export function totalDuration(legs: readonly TtLeg[]): number {
  let sum = 0;
  for (const l of legs) sum += l.waitTime + l.travelTime;
  return sum;
}
export function timetableDuration(legs: readonly TtLeg[]): number {
  let sum = 0;
  for (const l of legs) sum += timetabledWait(l) + timetabledTravel(l);
  return sum;
}

/**
 * `IsCompleteTimetable` (order_base.h) — every non-conditional leg has both its
 * travel and its wait flagged. Only a complete timetable may be auto-separated
 * across a shared group.
 */
export function isCompleteTimetable(legs: readonly TtLeg[]): boolean {
  if (legs.length === 0) return false;
  for (const l of legs) {
    if (l.conditional) continue;
    if (!l.travelTimetabled || !l.waitTimetabled) return false;
  }
  return true;
}

/** Why `changeTimetable` refused. */
export type TtError =
  | 'bad-mtf' | 'no-such-order' | 'only-wait-at-stations'
  | 'not-stopping-here' | 'conditional' | 'aircraft-speed';

export interface TtChangeResult {
  ok: boolean;
  /** True when the leg actually changed (a confirm-as-timetabled counts). */
  changed: boolean;
  error?: TtError;
}

/**
 * `CmdChangeTimetable` (:121-215), for one leg.
 *
 * The execute rule worth keeping: a value is written *either* when it differs
 * *or* when it is non-zero and not yet flagged — that second clause is how the
 * UI confirms an estimated time as a timetabled one without changing it
 * (`:186`, `:194`).
 */
export function changeTimetable(
  leg: TtLeg, mtf: number, data: number, isAircraft = false,
): TtChangeResult {
  if (mtf < 0 || mtf >= MTF_END) return { ok: false, changed: false, error: 'bad-mtf' };

  let waitTime = leg.waitTime;
  let travelTime = leg.travelTime;
  let maxSpeed = leg.maxSpeed;
  switch (mtf) {
    case Mtf.WaitTime: waitTime = data; break;
    case Mtf.TravelTime: travelTime = data; break;
    default:
      maxSpeed = data === 0 ? NO_SPEED_LIMIT : data; // 0 disables the limit (:159)
      break;
  }

  if (waitTime !== leg.waitTime) {
    if (leg.conditional) {
      // Conditional orders may carry a wait (`:171`).
    } else if (leg.noDestination) {
      return { ok: false, changed: false, error: 'not-stopping-here' };
    }
  }
  if (travelTime !== leg.travelTime && leg.conditional) {
    return { ok: false, changed: false, error: 'conditional' };
  }
  if (maxSpeed !== leg.maxSpeed && (leg.conditional || isAircraft)) {
    return { ok: false, changed: false, error: leg.conditional ? 'conditional' : 'aircraft-speed' };
  }

  switch (mtf) {
    case Mtf.WaitTime:
      if (waitTime !== leg.waitTime || (waitTime > 0 && !leg.waitTimetabled)) {
        leg.waitTime = waitTime;
        leg.waitTimetabled = waitTime > 0;
        return { ok: true, changed: true };
      }
      return { ok: true, changed: false };
    case Mtf.TravelTime:
      if (travelTime !== leg.travelTime || (travelTime > 0 && !leg.travelTimetabled)) {
        leg.travelTime = travelTime;
        leg.travelTimetabled = travelTime > 0;
        return { ok: true, changed: true };
      }
      return { ok: true, changed: false };
    default:
      if (maxSpeed !== leg.maxSpeed) {
        leg.maxSpeed = maxSpeed;
        return { ok: true, changed: true };
      }
      return { ok: true, changed: false };
  }
}

/**
 * `CmdBulkChangeTimetable` (:217-249): the same change on every leg, *via* the
 * per-leg command — so a leg that rejects the change is skipped, not fatal.
 * Returns how many legs actually changed.
 */
export function bulkChangeTimetable(
  legs: TtLeg[], mtf: number, data: number, isAircraft = false,
): number {
  if (mtf < 0 || mtf >= MTF_END) return 0;
  let n = 0;
  for (const leg of legs) {
    const r = changeTimetable(leg, mtf, data, isAircraft);
    if (r.ok && r.changed) n++;
  }
  return n;
}

/** The per-vehicle timetable counters the group commands touch. */
export interface TtCounters {
  id: number;
  latenessCounter: number;
  timetableStart: number;
  timetableStarted: boolean;
  autofill?: boolean;
  autofillPreserveWait?: boolean;
}

/**
 * `CmdSetVehicleOnTime` (:251-301).
 *
 * For a group this is *not* "zero everyone": it subtracts the **worst**
 * lateness from every started vehicle, so the group keeps its relative spacing
 * and only the worst offender lands exactly on time. Zeroing each vehicle would
 * destroy the separation `setTimetableStart` established.
 */
export function setVehicleOnTime(
  vehicles: TtCounters[], applyToGroup: boolean,
): { ok: boolean; error?: 'not-started' } {
  const first = vehicles[0];
  if (!first) return { ok: false, error: 'not-started' };
  if (!applyToGroup) {
    if (!first.timetableStarted) return { ok: false, error: 'not-started' };
    first.latenessCounter = 0;
    return { ok: true };
  }

  let mostLate = 0;
  for (const v of vehicles) {
    if (!v.timetableStarted) continue;
    if (v.latenessCounter > mostLate) mostLate = v.latenessCounter;
  }
  if (mostLate > 0) {
    for (const v of vehicles) {
      if (!v.timetableStarted) continue;
      v.latenessCounter -= mostLate;
    }
  }
  return { ok: true };
}

/**
 * `GetDateFromStartTick` (:45-55): the date a tick counter value lands on,
 * given today's date and how far into the day we are.
 */
export function dateFromStartTick(
  startTick: number, currentTick: number, currentDate: number, dateFract: number, dayTicks: number,
): number {
  const offset = startTick - currentTick + dateFract;
  return currentDate + Math.trunc(offset / dayTicks);
}

export type TtStartError = 'bad-date' | 'too-far-ahead' | 'too-far-behind' | 'incomplete';

/**
 * `VehicleTimetableSorter` (:303-338) — order by "how close to the first
 * station".
 *
 * Upstream's one non-obvious step is an unsigned underflow: a vehicle that is
 * not loading at its ordered station has not yet reached that timetable entry,
 * so its order index is decremented — and for order 0 that wraps to UINT_MAX,
 * deliberately placing vehicles *heading for* order 0 ahead of those *arriving
 * at* it. We have no unsigned order id, so the wrap is expressed directly: a
 * non-loading vehicle at order 0 sorts as `orders.length - 1`.
 */
export interface TtSortable extends TtCounters {
  currentOrder: number;
  loading: boolean;
  currentOrderTime: number;
  unitNumber: number;
}

export function timetableSortKey(v: TtSortable, numOrders: number): number {
  if (v.loading) return v.currentOrder;
  return v.currentOrder === 0 ? Math.max(numOrders - 1, 0) : v.currentOrder - 1;
}

export function sortByTimetable(vehicles: TtSortable[], numOrders: number): TtSortable[] {
  return [...vehicles].sort((a, b) => {
    const ka = timetableSortKey(a, numOrders);
    const kb = timetableSortKey(b, numOrders);
    if (ka !== kb) return kb - ka;                       // adjusted index, desc
    if (a.currentOrder !== b.currentOrder) return b.currentOrder - a.currentOrder;
    if (a.currentOrderTime !== b.currentOrderTime) return b.currentOrderTime - a.currentOrderTime;
    return b.unitNumber - a.unitNumber;
  });
}

/**
 * `CmdSetTimetableStart` (:340-410). `total` is the timetabled cycle duration;
 * pass 0 when unknown and `timetableAll` is false.
 *
 * The separation multiplies *then* divides (`:400`) so the rounding error does
 * not accumulate across the group.
 */
export function setTimetableStart(
  vehicles: TtSortable[], startTick: number, timetableAll: boolean,
  opts: {
    total: number; complete: boolean; numOrders: number;
    startDate: number; currentDate: number; maxDate: number; dayTicks: number;
  },
): { ok: boolean; error?: TtStartError } {
  if (opts.startDate < 0 || opts.startDate > opts.maxDate) return { ok: false, error: 'bad-date' };
  if (opts.startDate - opts.currentDate > dateAtStartOfYear(MAX_TIMETABLE_START_YEARS)) {
    return { ok: false, error: 'too-far-ahead' };
  }
  if (opts.currentDate - opts.startDate > DAYS_IN_LEAP_YEAR) {
    return { ok: false, error: 'too-far-behind' };
  }
  if (timetableAll && !opts.complete) return { ok: false, error: 'incomplete' };
  if (timetableAll && opts.startDate + Math.trunc(opts.total / opts.dayTicks) > opts.maxDate) {
    return { ok: false, error: 'bad-date' };
  }

  const vehs = timetableAll ? sortByTimetable(vehicles, opts.numOrders) : vehicles.slice(0, 1);
  const num = vehs.length;
  if (num === 0) return { ok: false, error: 'incomplete' };
  vehs.forEach((w, idx) => {
    w.latenessCounter = 0;
    w.timetableStarted = false;
    w.timetableStart = startTick + Math.trunc((idx * opts.total) / num);
  });
  return { ok: true };
}

/**
 * `CmdAutofillTimetable` (:412-450). Turning it on clears "started" and the
 * start tick but **not** the times — they are overwritten as each order is
 * reached. Only one vehicle in a shared group may autofill, so enabling it
 * clears the flag on every other member.
 */
export function setAutofill(
  vehicle: TtCounters, group: TtCounters[], autofill: boolean, preserveWaitTime = false,
): void {
  if (autofill) {
    vehicle.autofill = true;
    vehicle.timetableStarted = false;
    vehicle.autofillPreserveWait = preserveWaitTime;
    vehicle.timetableStart = 0;
    vehicle.latenessCounter = 0;
  } else {
    vehicle.autofill = false;
    vehicle.autofillPreserveWait = false;
  }
  for (const v of group) {
    if (v.id === vehicle.id) continue;
    v.autofill = false;
    v.autofillPreserveWait = false;
  }
}

/**
 * The measured time autofill writes (`:531`):
 * `CeilDiv(max(timeTaken, 1), TICKS_PER_SECOND) * TICKS_PER_SECOND` — rounded
 * up to a whole second, and never zero, so two orders processed in the same
 * tick still consume one tick each.
 */
export function autofillTimeToSet(timeTaken: number): number {
  const t = Math.max(timeTaken, 1);
  return Math.ceil(t / TICKS_PER_SECOND) * TICKS_PER_SECOND;
}

/** What one autofill measurement decided. */
export type AutofillStep =
  | { kind: 'none' }
  | { kind: 'travel'; time: number; timetabled: boolean }
  | { kind: 'wait'; time: number; timetabled: boolean };

/**
 * The measurement branch of `UpdateVehicleTimetable` (:508-538).
 *
 * `remeasureWait` is the key term: a leg whose wait is not flagged is always
 * remeasured, and an autofilling vehicle remeasures it too unless the player
 * asked to preserve waits. `timetabled` on the write is `autofilling`, so
 * autofill produces *flagged* times while ordinary running produces unflagged
 * estimates — which is exactly what makes an autofilled timetable "complete".
 */
export function autofillMeasure(
  leg: TtLeg, travelling: boolean, timeTaken: number,
  autofilling: boolean, preserveWait: boolean,
): AutofillStep {
  const remeasureWait = !leg.waitTimetabled || (autofilling && !preserveWait);
  if (leg.conditional) return { kind: 'none' };
  if (!(travelling || timeTaken > leg.waitTime || remeasureWait)) return { kind: 'none' };

  const time = autofillTimeToSet(timeTaken);
  if (travelling && (autofilling || !leg.travelTimetabled)) {
    return { kind: 'travel', time, timetabled: autofilling };
  }
  if (!travelling && (autofilling || !leg.waitTimetabled)) {
    return { kind: 'wait', time, timetabled: autofilling };
  }
  return { kind: 'none' };
}

/** Apply an `autofillMeasure` result to the leg. */
export function applyAutofillStep(leg: TtLeg, step: AutofillStep): void {
  if (step.kind === 'travel') {
    leg.travelTime = step.time;
    leg.travelTimetabled = step.timetabled;
  } else if (step.kind === 'wait') {
    leg.waitTime = step.time;
    leg.waitTimetabled = step.timetabled;
  }
}

/* --------------------------------------------------------- arrival table */

/** One row of the arrival/departure column; `null` = not determinable. */
export interface ArrivalDeparture {
  arrival: number | null;
  departure: number | null;
}

/**
 * `FillTimetableArrivalDepartureTable` (timetable_gui.cpp:120-172): walk the
 * orders cyclically from `start`, accumulating timetabled travel then wait.
 *
 * It **stops at the first leg whose time cannot be determined** — everything
 * after an unknown leg stays unknown rather than being guessed, which is why a
 * half-filled timetable shows a half-filled column instead of nonsense.
 */
export function arrivalDepartureTable(
  legs: readonly TtLeg[], start: number, travelling: boolean, offset = 0,
): ArrivalDeparture[] {
  const table: ArrivalDeparture[] = legs.map(() => ({ arrival: null, departure: null }));
  if (legs.length < 2 || start < 0 || start >= legs.length) return table;

  let sum = offset;
  let i = start;
  do {
    const leg = legs[i]!;
    if (travelling || i !== start) {
      if (!leg.travelTimetabled) return table;
      sum += leg.travelTime;
      table[i]!.arrival = sum;
    }
    if (!leg.waitTimetabled) return table;
    sum += leg.waitTime;
    table[i]!.departure = sum;
    i = (i + 1) % legs.length;
  } while (i !== start);

  // Loading at a scheduled station still leaves the first order's travel leg.
  if (!travelling) {
    const leg = legs[i]!;
    if (!leg.travelTimetabled) return table;
    sum += leg.travelTime;
    table[i]!.arrival = sum;
  }
  return table;
}
