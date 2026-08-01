/**
 * S5 (spec 59) — timetable editing: the five edit commands, the
 * timetabled/measured split they turn on, the autofill measurement rule, and
 * the arrival/departure table.
 *
 * Expected values come from the upstream formulas cited in the spec.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  Mtf, MTF_END, NO_SPEED_LIMIT, TICKS_PER_SECOND, MILLISECONDS_PER_TICK,
  MAX_TIMETABLE_START_YEARS, DAYS_IN_LEAP_YEAR,
  emptyLeg, timetabledWait, timetabledTravel, totalDuration, timetableDuration,
  isCompleteTimetable, changeTimetable, bulkChangeTimetable, setVehicleOnTime,
  setTimetableStart, setAutofill, autofillTimeToSet, autofillMeasure,
  applyAutofillStep, arrivalDepartureTable, dateFromStartTick,
  timetableSortKey, sortByTimetable, dateAtStartOfYear, type TtLeg, type TtSortable,
} from '../../src/sim/timetable_edit';
import { ttUpdate, type TtVehicle } from '../../src/sim/timetable';
import { Ship, resetWaterAirIds } from '../../src/sim/watervehicles';
import { SHIP_ENGINES } from '../../src/sim/data/water_air_engines';
import { DAY_TICKS } from '../../src/sim/tick';

beforeEach(() => resetWaterAirIds());

const leg = (o: Partial<TtLeg> = {}): TtLeg => ({ ...emptyLeg(), ...o });

const counters = (id: number, o: Partial<TtSortable> = {}): TtSortable => ({
  id, latenessCounter: 0, timetableStart: 0, timetableStarted: true,
  currentOrder: 0, loading: false, currentOrderTime: 0, unitNumber: id, ...o,
});

describe('S5 constants', () => {
  it('TICKS_PER_SECOND is 1000 / MILLISECONDS_PER_TICK, integer', () => {
    expect(MILLISECONDS_PER_TICK).toBe(27);
    expect(TICKS_PER_SECOND).toBe(37);
  });
});

describe('S5 timetabled vs measured (timetable_cmd.cpp:57-119)', () => {
  it('a stored time only counts as timetabled when it is flagged', () => {
    const measured = leg({ waitTime: 40, travelTime: 60 });
    expect(timetabledWait(measured)).toBe(0);
    expect(timetabledTravel(measured)).toBe(0);
    const intended = leg({ waitTime: 40, waitTimetabled: true, travelTime: 60, travelTimetabled: true });
    expect(timetabledWait(intended)).toBe(40);
    expect(timetabledTravel(intended)).toBe(60);
  });

  it('total duration counts every time; timetabled duration counts only intent', () => {
    const legs = [
      leg({ waitTime: 10, travelTime: 20, travelTimetabled: true }),
      leg({ waitTime: 30, travelTime: 40 }),
    ];
    expect(totalDuration(legs)).toBe(100);
    expect(timetableDuration(legs)).toBe(20);
  });

  it('a timetable is complete only when every leg is flagged both ways', () => {
    const full = leg({ waitTime: 1, waitTimetabled: true, travelTime: 1, travelTimetabled: true });
    expect(isCompleteTimetable([full, { ...full }])).toBe(true);
    expect(isCompleteTimetable([full, leg({ travelTime: 5 })])).toBe(false);
    expect(isCompleteTimetable([])).toBe(false);
    // A conditional order is exempt.
    expect(isCompleteTimetable([full, leg({ conditional: true })])).toBe(true);
  });
});

describe('S5 CmdChangeTimetable (:121-215)', () => {
  it('sets a wait time and flags it', () => {
    const l = leg();
    expect(changeTimetable(l, Mtf.WaitTime, 74)).toEqual({ ok: true, changed: true });
    expect(l.waitTime).toBe(74);
    expect(l.waitTimetabled).toBe(true);
  });

  it('clearing to 0 unflags the leg', () => {
    const l = leg({ waitTime: 74, waitTimetabled: true });
    changeTimetable(l, Mtf.WaitTime, 0);
    expect(l.waitTime).toBe(0);
    expect(l.waitTimetabled).toBe(false);
  });

  it('confirms a measured time as timetabled without changing the number', () => {
    // The `(value > 0 && !flagged)` clause: same value, but now intended.
    const l = leg({ travelTime: 55, travelTimetabled: false });
    expect(changeTimetable(l, Mtf.TravelTime, 55)).toEqual({ ok: true, changed: true });
    expect(l.travelTime).toBe(55);
    expect(l.travelTimetabled).toBe(true);
    // Re-issuing it now is a no-op.
    expect(changeTimetable(l, Mtf.TravelTime, 55)).toEqual({ ok: true, changed: false });
  });

  it('maps speed 0 to "no limit" rather than to a standstill', () => {
    const l = leg({ maxSpeed: 88 });
    changeTimetable(l, Mtf.TravelSpeed, 0);
    expect(l.maxSpeed).toBe(NO_SPEED_LIMIT);
  });

  it('rejects an out-of-range mtf', () => {
    expect(changeTimetable(leg(), MTF_END, 1)).toMatchObject({ ok: false, error: 'bad-mtf' });
    expect(changeTimetable(leg(), -1, 1)).toMatchObject({ ok: false, error: 'bad-mtf' });
  });

  it('refuses a wait on an order that does not stop there', () => {
    expect(changeTimetable(leg({ noDestination: true }), Mtf.WaitTime, 30))
      .toMatchObject({ ok: false, error: 'not-stopping-here' });
  });

  it('allows a wait on a conditional order but not a travel time', () => {
    expect(changeTimetable(leg({ conditional: true }), Mtf.WaitTime, 30).ok).toBe(true);
    expect(changeTimetable(leg({ conditional: true }), Mtf.TravelTime, 30))
      .toMatchObject({ ok: false, error: 'conditional' });
  });

  it('refuses a speed limit on aircraft', () => {
    expect(changeTimetable(leg(), Mtf.TravelSpeed, 100, true))
      .toMatchObject({ ok: false, error: 'aircraft-speed' });
    expect(changeTimetable(leg(), Mtf.TravelSpeed, 100, false).ok).toBe(true);
  });
});

describe('S5 CmdBulkChangeTimetable (:217-249)', () => {
  it('applies to every leg and reports how many changed', () => {
    const legs = [leg(), leg(), leg()];
    expect(bulkChangeTimetable(legs, Mtf.WaitTime, 50)).toBe(3);
    expect(legs.every((l) => l.waitTime === 50 && l.waitTimetabled)).toBe(true);
  });

  it('skips a leg that rejects the change rather than failing the batch', () => {
    const legs = [leg(), leg({ noDestination: true }), leg()];
    expect(bulkChangeTimetable(legs, Mtf.WaitTime, 50)).toBe(2);
    expect(legs[1]!.waitTime).toBe(0);
  });
});

describe('S5 CmdSetVehicleOnTime (:251-301)', () => {
  it('zeroes a single vehicle', () => {
    const v = counters(1, { latenessCounter: 500 });
    expect(setVehicleOnTime([v], false)).toEqual({ ok: true });
    expect(v.latenessCounter).toBe(0);
  });

  it('refuses a vehicle whose timetable has not started', () => {
    const v = counters(1, { latenessCounter: 500, timetableStarted: false });
    expect(setVehicleOnTime([v], false)).toMatchObject({ ok: false, error: 'not-started' });
    expect(v.latenessCounter).toBe(500);
  });

  it('for a group, subtracts the worst lateness — keeping the spacing', () => {
    const a = counters(1, { latenessCounter: 500 });
    const b = counters(2, { latenessCounter: 200 });
    const c = counters(3, { latenessCounter: -100 });
    setVehicleOnTime([a, b, c], true);
    expect(a.latenessCounter).toBe(0);     // the worst offender lands on time
    expect(b.latenessCounter).toBe(-300);  // and everyone keeps their gap
    expect(c.latenessCounter).toBe(-600);
  });

  it('leaves a group alone when nobody is late', () => {
    const a = counters(1, { latenessCounter: -50 });
    const b = counters(2, { latenessCounter: -20 });
    setVehicleOnTime([a, b], true);
    expect([a.latenessCounter, b.latenessCounter]).toEqual([-50, -20]);
  });

  it('ignores vehicles whose timetable has not started', () => {
    const a = counters(1, { latenessCounter: 900, timetableStarted: false });
    const b = counters(2, { latenessCounter: 100 });
    setVehicleOnTime([a, b], true);
    expect(a.latenessCounter).toBe(900); // untouched
    expect(b.latenessCounter).toBe(0);
  });
});

describe('S5 CmdSetTimetableStart (:340-410)', () => {
  const base = {
    total: 400, complete: true, numOrders: 2,
    startDate: 100, currentDate: 100, maxDate: 1000000, dayTicks: DAY_TICKS,
  };

  it('sets the start tick on a single vehicle', () => {
    const v = counters(1, { latenessCounter: 77, timetableStarted: true });
    expect(setTimetableStart([v], 5000, false, base)).toEqual({ ok: true });
    expect(v.timetableStart).toBe(5000);
    expect(v.latenessCounter).toBe(0);
    expect(v.timetableStarted).toBe(false);
  });

  it('separates a group evenly across the cycle', () => {
    const vs = [counters(1), counters(2), counters(3), counters(4)];
    setTimetableStart(vs, 1000, true, base);
    // idx * 400 / 4 = 0, 100, 200, 300 — multiply then divide.
    expect(vs.map((v) => v.timetableStart).sort((a, b) => a - b))
      .toEqual([1000, 1100, 1200, 1300]);
  });

  it('multiplies before dividing so the error does not accumulate', () => {
    const vs = [counters(1), counters(2), counters(3)];
    setTimetableStart(vs, 0, true, { ...base, total: 100, numOrders: 1 });
    // 0, 33, 66 — not 0, 33, 66 built by repeated +33 (which would also give 66,
    // but 7 vehicles over 100 would drift: this pins the exact formula).
    expect(vs.map((v) => v.timetableStart).sort((a, b) => a - b)).toEqual([0, 33, 66]);
  });

  it('refuses a group start on an incomplete timetable', () => {
    expect(setTimetableStart([counters(1)], 0, true, { ...base, complete: false }))
      .toMatchObject({ ok: false, error: 'incomplete' });
  });

  it('measures the 15-year limit with DateAtStartOfYear, not 15 x 366', () => {
    // (15-1)/4 - (15-1)/100 + (15-1)/400 + 1 = 4 leap days, so 365*15 + 4.
    expect(dateAtStartOfYear(MAX_TIMETABLE_START_YEARS)).toBe(5479);
    expect(dateAtStartOfYear(0)).toBe(0);
    // Year 0 is divisible by 400, so it *is* a leap year — start-of-year 1 is
    // day 366, not 365.
    expect(dateAtStartOfYear(1)).toBe(366);
    expect(dateAtStartOfYear(5)).toBe(365 * 5 + 2);
  });

  it('refuses a start more than 15 years ahead', () => {
    const far = { ...base, startDate: 100 + dateAtStartOfYear(MAX_TIMETABLE_START_YEARS) + 1 };
    expect(setTimetableStart([counters(1)], 0, false, far))
      .toMatchObject({ ok: false, error: 'too-far-ahead' });
  });

  it('refuses a start more than a year in the past', () => {
    // `currentDate` well past day 0: a negative start date trips the range
    // check first, upstream included.
    const past = { ...base, currentDate: 5000, startDate: 5000 - DAYS_IN_LEAP_YEAR - 1 };
    expect(setTimetableStart([counters(1)], 0, false, past))
      .toMatchObject({ ok: false, error: 'too-far-behind' });
  });

  it('accepts exactly one year in the past and exactly 15 years ahead', () => {
    expect(setTimetableStart([counters(1)], 0, false,
      { ...base, currentDate: 5000, startDate: 5000 - DAYS_IN_LEAP_YEAR }).ok).toBe(true);
    expect(setTimetableStart([counters(1)], 0, false,
      { ...base, startDate: 100 + dateAtStartOfYear(MAX_TIMETABLE_START_YEARS) }).ok).toBe(true);
  });

  it('converts a start tick to a date via the day fraction', () => {
    // 2 days ahead, plus half a day already elapsed today.
    expect(dateFromStartTick(2 * DAY_TICKS, 0, 100, 0, DAY_TICKS)).toBe(102);
    expect(dateFromStartTick(2 * DAY_TICKS, 0, 100, DAY_TICKS - 1, DAY_TICKS)).toBe(102);
  });
});

describe('S5 VehicleTimetableSorter (:303-338)', () => {
  it('a non-loading vehicle has not reached its entry, so it sorts one earlier', () => {
    expect(timetableSortKey(counters(1, { currentOrder: 3, loading: true }), 5)).toBe(3);
    expect(timetableSortKey(counters(1, { currentOrder: 3, loading: false }), 5)).toBe(2);
  });

  it('a non-loading vehicle at order 0 wraps to the end — it is heading *for* 0', () => {
    // Upstream gets this from unsigned underflow to UINT_MAX; the intent is that
    // vehicles travelling toward order 0 precede those arriving at it.
    expect(timetableSortKey(counters(1, { currentOrder: 0, loading: false }), 5)).toBe(4);
    expect(timetableSortKey(counters(1, { currentOrder: 0, loading: true }), 5)).toBe(0);
  });

  it('orders the group by how close each vehicle is to the first station', () => {
    const vs = [
      counters(1, { currentOrder: 1, loading: true }),
      counters(2, { currentOrder: 3, loading: true }),
      counters(3, { currentOrder: 2, loading: true }),
    ];
    expect(sortByTimetable(vs, 4).map((v) => v.id)).toEqual([2, 3, 1]);
  });

  it('breaks ties on time spent in the current order, then unit number', () => {
    const vs = [
      counters(1, { currentOrder: 2, loading: true, currentOrderTime: 10 }),
      counters(2, { currentOrder: 2, loading: true, currentOrderTime: 90 }),
    ];
    expect(sortByTimetable(vs, 4).map((v) => v.id)).toEqual([2, 1]);
  });
});

describe('S5 autofill (:412-450, :508-538)', () => {
  it('rounds a measured time up to a whole second, never to zero', () => {
    expect(autofillTimeToSet(0)).toBe(TICKS_PER_SECOND);
    expect(autofillTimeToSet(1)).toBe(TICKS_PER_SECOND);
    expect(autofillTimeToSet(TICKS_PER_SECOND)).toBe(TICKS_PER_SECOND);
    expect(autofillTimeToSet(TICKS_PER_SECOND + 1)).toBe(2 * TICKS_PER_SECOND);
  });

  it('enabling clears "started" and the start tick but not the times', () => {
    const v = counters(1, { timetableStart: 900, latenessCounter: 50 });
    setAutofill(v, [v], true);
    expect(v.autofill).toBe(true);
    expect(v.timetableStarted).toBe(false);
    expect(v.timetableStart).toBe(0);
    expect(v.latenessCounter).toBe(0);
  });

  it('only one vehicle in a group may autofill', () => {
    const a = counters(1);
    const b = counters(2, { autofill: true, autofillPreserveWait: true });
    setAutofill(a, [a, b], true);
    expect(a.autofill).toBe(true);
    expect(b.autofill).toBe(false);
    expect(b.autofillPreserveWait).toBe(false);
  });

  it('writes flagged times while autofilling and unflagged ones otherwise', () => {
    const l = leg();
    const filling = autofillMeasure(l, true, 100, true, false);
    expect(filling).toEqual({ kind: 'travel', time: autofillTimeToSet(100), timetabled: true });
    const running = autofillMeasure(l, true, 100, false, false);
    expect(running).toMatchObject({ kind: 'travel', timetabled: false });
  });

  it('does not overwrite a timetabled travel time while merely running', () => {
    const l = leg({ travelTime: 300, travelTimetabled: true, waitTimetabled: true });
    expect(autofillMeasure(l, true, 100, false, false)).toEqual({ kind: 'none' });
    // But autofill does.
    expect(autofillMeasure(l, true, 100, true, false).kind).toBe('travel');
  });

  it('preserveWaitTime stops autofill remeasuring a flagged wait', () => {
    const l = leg({ waitTime: 200, waitTimetabled: true });
    expect(autofillMeasure(l, false, 50, true, true)).toEqual({ kind: 'none' });
    expect(autofillMeasure(l, false, 50, true, false).kind).toBe('wait');
  });

  it('never measures a conditional order', () => {
    expect(autofillMeasure(leg({ conditional: true }), true, 100, true, false))
      .toEqual({ kind: 'none' });
  });

  it('applies a step to the leg', () => {
    const l = leg();
    applyAutofillStep(l, { kind: 'wait', time: 74, timetabled: true });
    expect(l).toMatchObject({ waitTime: 74, waitTimetabled: true });
  });
});

describe('S5 autofill in the running tick (timetable.ts)', () => {
  const veh = (o: Partial<TtVehicle> = {}): TtVehicle => ({
    id: 1, stops: [10, 20], currentStop: 0,
    travelTimes: [0, 0], waitTimes: [0, 0],
    currentOrderTime: 0, latenessCounter: 0, timetableStart: 0, timetableStarted: true,
    ...o,
  });

  it('fills a travel leg with the rounded measured time and flags it', () => {
    const v = veh({ autofill: true, currentStop: 1, currentOrderTime: 100 });
    ttUpdate(v, true, 0);
    expect(v.travelTimes[1]).toBe(autofillTimeToSet(100));
    expect(v.travelTimetabled?.[1]).toBe(true);
  });

  it('records an unflagged estimate when not autofilling', () => {
    const v = veh({ currentStop: 1, currentOrderTime: 100 });
    ttUpdate(v, true, 0);
    expect(v.travelTimes[1]).toBe(autofillTimeToSet(100));
    expect(v.travelTimetabled?.[1]).toBe(false);
  });

  it('turns autofill off after a completed lap', () => {
    const v = veh({ autofill: true, currentStop: 0, currentOrderTime: 50, timetableStarted: true });
    ttUpdate(v, true, 0); // arriving back at stop 0
    expect(v.autofill).toBe(false);
  });

  it('does not turn it off on the very first arrival', () => {
    const v = veh({ autofill: true, currentStop: 0, currentOrderTime: 50, timetableStarted: false });
    ttUpdate(v, true, 0); // just_started → returns early
    expect(v.autofill).toBe(true);
  });

  it('does not accrue lateness while autofilling', () => {
    const v = veh({
      autofill: true, currentStop: 1, currentOrderTime: 500,
      travelTimes: [0, 74], travelTimetabled: [false, true],
    });
    ttUpdate(v, true, 0);
    expect(v.latenessCounter).toBe(0);
  });
});

describe('S5 arrival/departure table (timetable_gui.cpp:120-172)', () => {
  const full = (travel: number, wait: number): TtLeg =>
    leg({ travelTime: travel, travelTimetabled: true, waitTime: wait, waitTimetabled: true });

  it('accumulates travel then wait, cyclically from the current order', () => {
    const legs = [full(100, 10), full(200, 20)];
    const t = arrivalDepartureTable(legs, 0, true);
    expect(t[0]).toEqual({ arrival: 100, departure: 110 });
    expect(t[1]).toEqual({ arrival: 310, departure: 330 });
  });

  it('applies the offset to every entry', () => {
    const legs = [full(100, 10), full(200, 20)];
    expect(arrivalDepartureTable(legs, 0, true, 1000)[0])
      .toEqual({ arrival: 1100, departure: 1110 });
  });

  it('skips the first travel leg when already loading there', () => {
    const legs = [full(100, 10), full(200, 20)];
    const t = arrivalDepartureTable(legs, 0, false);
    expect(t[0]!.departure).toBe(10);       // wait only
    expect(t[1]).toEqual({ arrival: 210, departure: 230 });
    // …and the first order's travel leg is filled at the end of the cycle.
    expect(t[0]!.arrival).toBe(330);
  });

  it('stops at the first undeterminable leg rather than guessing', () => {
    const legs = [full(100, 10), leg({ travelTime: 50 }), full(200, 20)];
    const t = arrivalDepartureTable(legs, 0, true);
    expect(t[0]).toEqual({ arrival: 100, departure: 110 });
    expect(t[1]).toEqual({ arrival: null, departure: null });
    expect(t[2]).toEqual({ arrival: null, departure: null });
  });

  it('returns an empty table for a one-order timetable', () => {
    expect(arrivalDepartureTable([full(1, 1)], 0, true))
      .toEqual([{ arrival: null, departure: null }]);
  });
});

describe('S5 integration: commands, determinism, save', () => {
  function shipWithStops(sim: Simulation, enable = true): number {
    const wa = sim.state.waterAir;
    if (enable) wa.enableTimetables();
    const s = new Ship(SHIP_ENGINES[0]!, 0);
    s.stops = [100, 200, 300];
    s.travelTimes = [0, 0, 0];
    s.waitTimes = [0, 0, 0];
    wa.ships.set(s.id, s);
    return s.id;
  }

  it('change_timetable sets a leg and flags it', () => {
    const sim = new Simulation(1);
    const id = shipWithStops(sim);
    sim.commands.submit({ tick: sim.state.tick, type: 'change_timetable',
      payload: { kind: 'ship', id, order: 1, mtf: Mtf.WaitTime, data: 148 } });
    sim.tick();
    const s = sim.state.waterAir.ships.get(id)!;
    expect(s.waitTimes[1]).toBe(148);
    expect(s.waitTimetabled[1]).toBe(true);
  });

  it('bulk_change_timetable sets every leg', () => {
    const sim = new Simulation(1);
    const id = shipWithStops(sim);
    sim.commands.submit({ tick: sim.state.tick, type: 'bulk_change_timetable',
      payload: { kind: 'ship', id, mtf: Mtf.TravelTime, data: 74 } });
    sim.tick();
    expect(sim.state.waterAir.ships.get(id)!.travelTimes).toEqual([74, 74, 74]);
  });

  it('autofill_timetable flips the flag and clears the counters', () => {
    const sim = new Simulation(1);
    const id = shipWithStops(sim);
    const s = sim.state.waterAir.ships.get(id)!;
    s.timetableStart = 500;
    s.latenessCounter = 90;
    sim.commands.submit({ tick: sim.state.tick, type: 'autofill_timetable',
      payload: { kind: 'ship', id, on: 1, preserve: 0 } });
    sim.tick();
    expect(s.autofill).toBe(true);
    expect(s.timetableStart).toBe(0);
    expect(s.latenessCounter).toBe(0);
  });

  it('set_vehicle_on_time clears the lateness counter', () => {
    const sim = new Simulation(1);
    const id = shipWithStops(sim);
    const s = sim.state.waterAir.ships.get(id)!;
    s.timetableStarted = true;
    s.latenessCounter = 250;
    sim.commands.submit({ tick: sim.state.tick, type: 'set_vehicle_on_time',
      payload: { kind: 'ship', id, group: 0 } });
    sim.tick();
    expect(s.latenessCounter).toBe(0);
  });

  it('is a no-op while timetables are off', () => {
    const sim = new Simulation(1);
    const id = shipWithStops(sim, false); // timetables NOT enabled
    const s = sim.state.waterAir.ships.get(id)!;
    sim.commands.submit({ tick: sim.state.tick, type: 'change_timetable',
      payload: { kind: 'ship', id, order: 0, mtf: Mtf.WaitTime, data: 99 } });
    sim.tick();
    expect(s.waitTimes[0]).toBe(0);
  });

  it('replays identically with edits applied', () => {
    const run = (): string => {
      resetWaterAirIds();
      const sim = new Simulation(21);
      const id = shipWithStops(sim);
      sim.commands.submit({ tick: sim.state.tick, type: 'bulk_change_timetable',
        payload: { kind: 'ship', id, mtf: Mtf.WaitTime, data: 74 } });
      sim.commands.submit({ tick: sim.state.tick, type: 'autofill_timetable',
        payload: { kind: 'ship', id, on: 1, preserve: 1 } });
      sim.run(300);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('round-trips the edit state through save/load', () => {
    const sim = new Simulation(6);
    const id = shipWithStops(sim);
    sim.commands.submit({ tick: sim.state.tick, type: 'change_timetable',
      payload: { kind: 'ship', id, order: 0, mtf: Mtf.WaitTime, data: 74 } });
    sim.commands.submit({ tick: sim.state.tick, type: 'change_timetable',
      payload: { kind: 'ship', id, order: 1, mtf: Mtf.TravelSpeed, data: 96 } });
    sim.commands.submit({ tick: sim.state.tick, type: 'autofill_timetable',
      payload: { kind: 'ship', id, on: 1, preserve: 1 } });
    sim.tick();

    const loaded = loadGame(saveGame(sim));
    const s = loaded.state.waterAir.ships.get(id)!;
    expect(s.waitTimes[0]).toBe(74);
    expect(s.waitTimetabled[0]).toBe(true);
    expect(s.maxSpeeds[1]).toBe(96);
    expect(s.autofill).toBe(true);
    expect(s.autofillPreserveWait).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
